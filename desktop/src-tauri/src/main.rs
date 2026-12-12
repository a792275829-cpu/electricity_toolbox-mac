use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem, Submenu},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

fn webview_pilot() -> bool {
    cfg!(debug_assertions) && std::env::var("TOOLBOX_WEBVIEW_PILOT").as_deref() == Ok("1")
}

fn webview_sample() -> bool {
    cfg!(debug_assertions) && std::env::var("TOOLBOX_WEBVIEW_UI_SAMPLE").as_deref() == Ok("1")
}

fn webview_fixture() -> bool {
    webview_pilot() || webview_sample()
}

struct Backend {
    input: Arc<Mutex<ChildStdin>>,
    child: Mutex<Child>,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>,
    next_id: AtomicU64,
    disconnected: Arc<AtomicBool>,
}

impl Backend {
    fn launch(app: &tauri::AppHandle) -> Result<Arc<Self>, String> {
        let resources = app
            .path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("payload");
        let override_root = std::env::var_os("TOOLBOX_WORKSPACE").map(PathBuf::from);
        let use_data_home = override_root.is_none();
        let managed = !cfg!(debug_assertions) && use_data_home;
        let default_home = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let app_home = std::env::var_os("TOOLBOX_APP_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                if cfg!(debug_assertions) {
                    default_home.join("development")
                } else {
                    default_home
                }
            });
        let root = if let Some(path) = override_root {
            path
        } else if cfg!(debug_assertions) {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap()
                .parent()
                .unwrap()
                .to_path_buf()
        } else {
            app_home.join("app")
        };
        let runtime = resources.join("runtime");
        let bundled = runtime.join("python/bin/python3");
        let python = if cfg!(debug_assertions) {
            let venv = root.join(".venv/bin/python");
            if venv.is_file() {
                venv
            } else if bundled.is_file() {
                bundled
            } else {
                venv
            }
        } else if bundled.is_file() {
            bundled
        } else {
            return Err("内置 Python 不完整，请重新安装完整发行版。".into());
        };
        if !python.is_file() {
            return Err("Python 环境未初始化，请先运行 setup_macos.command。".into());
        }
        if managed {
            let mut setup = Command::new(&python);
            setup
                .args(["-I", "-B"])
                .arg(resources.join("bootstrap/prepare_workspace.py"))
                .arg(&resources)
                .arg(&app_home)
                .arg("--managed");
            let output = setup.output().map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Err(String::from_utf8_lossy(&output.stderr).to_string());
            }
        } else if use_data_home {
            let mut setup = Command::new(&python);
            setup
                .args(["-B"])
                .arg(root.join("packaging/tauri/workspace_layout.py"))
                .arg(&app_home);
            let output = setup.output().map_err(|e| e.to_string())?;
            if !output.status.success() {
                return Err(String::from_utf8_lossy(&output.stderr).to_string());
            }
        }
        let mut command = Command::new(&python);
        let entry = if webview_fixture() {
            root.join("desktop/tests/python/webview_pilot_entry.py")
        } else {
            root.join("desktop/python/service_bridge.py")
        };
        command
            .args(["-u", "-B"])
            .arg(entry)
            .arg("--workspace")
            .arg(&root)
            .current_dir(&root)
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .env("PYTHONNOUSERSITE", "1")
            .env("TOOLBOX_PYTHON", &python)
            .env("PYTHONDONTWRITEBYTECODE", "1")
            .env("TOOLBOX_CODE_ROOT", &root)
            .env(
                "TOOLBOX_APP_VERSION",
                app.package_info().version.to_string(),
            );
        if webview_fixture() {
            // Offline sample / pilot never touches live sites.
            command.env("TOOLBOX_WEBVIEW_PILOT_FIXTURE", "1");
        }
        if let Ok(executable) = std::env::current_exe() {
            if let Some(bundle) = executable
                .ancestors()
                .find(|p| p.extension().is_some_and(|x| x == "app"))
            {
                command.env("TOOLBOX_APP_BUNDLE", bundle);
            }
        }
        command
            .env_remove("PYTHONHOME")
            .env_remove("PYTHONPATH")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if use_data_home {
            command.env("TOOLBOX_DATA_ROOT", app_home.join("data"));
        }
        if runtime.is_dir() {
            command
                .env("TOOLBOX_PORTABLE", "1")
                .env("PLAYWRIGHT_BROWSERS_PATH", runtime.join("ms-playwright"));
            let node = runtime.join("node/bin/node");
            if node.is_file() {
                command.env("TOOLBOX_NODE", node);
            }
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("无法启动 Python：{e}"))?;
        let input = Arc::new(Mutex::new(
            child.stdin.take().ok_or("Python stdin unavailable")?,
        ));
        let output = child.stdout.take().ok_or("Python stdout unavailable")?;
        let errors = child.stderr.take().ok_or("Python stderr unavailable")?;
        let pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let responses = Arc::clone(&pending);
        let disconnected = Arc::new(AtomicBool::new(false));
        let stream_closed = Arc::clone(&disconnected);
        let handle = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Ok(value) = serde_json::from_str::<Value>(&line) {
                    if let Some(id) = value.get("id").and_then(Value::as_u64) {
                        if let Some(sender) = responses.lock().unwrap().remove(&id) {
                            let _ = sender.send(value);
                        }
                    } else if let Some(event) = value.get("event") {
                        if event.get("kind").and_then(Value::as_str) == Some("task-finished") {
                            if let (Some(name), Some(state)) =
                                (event["name"].as_str(), event["state"].as_str())
                            {
                                let name = name.to_owned();
                                let state = state.to_owned();
                                let app = handle.clone();
                                let _ = handle
                                    .run_on_main_thread(move || notify_task(&app, &name, &state));
                            }
                        } else {
                            let _ = handle.emit("backend-event", event);
                        }
                    }
                }
            }
            {
                let mut responses = responses.lock().unwrap();
                stream_closed.store(true, Ordering::Release);
                responses.clear();
            }
            if !handle
                .try_state::<State>()
                .map(|s| s.closed.load(Ordering::Acquire))
                .unwrap_or(false)
            {
                let _ = handle.emit(
                    "backend-error",
                    "业务后台已退出。请核对输出后重新启动；写入和上传不会自动重试。",
                );
                show_main_window(&handle);
            }
        });
        std::thread::spawn(move || {
            // stderr also carries library warnings and business diagnostics.
            let _ = std::io::copy(&mut BufReader::new(errors), &mut std::io::sink());
        });
        Ok(Arc::new(Self {
            input,
            child: Mutex::new(child),
            pending,
            next_id: AtomicU64::new(1),
            disconnected,
        }))
    }

    fn is_disconnected(&self) -> bool {
        self.disconnected.load(Ordering::Acquire)
            || self
                .child
                .lock()
                .unwrap()
                .try_wait()
                .ok()
                .flatten()
                .is_some()
    }

    fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        {
            let mut pending = self.pending.lock().unwrap();
            if self.is_disconnected() {
                return Err("Python 任务服务已退出".into());
            }
            pending.insert(id, tx);
        }
        let payload = json!({"id":id,"method":method,"params":params}).to_string() + "\n";
        if let Err(error) = self.input.lock().unwrap().write_all(payload.as_bytes()) {
            self.pending.lock().unwrap().remove(&id);
            if error.kind() == std::io::ErrorKind::BrokenPipe {
                self.disconnected.store(true, Ordering::Release);
            }
            return Err(error.to_string());
        }
        let timeout = Duration::from_secs(30);
        let response = rx.recv_timeout(timeout).map_err(|e| {
            self.pending.lock().unwrap().remove(&id);
            e.to_string()
        })?;
        if let Some(error) = response.get("error") {
            Err(error.as_str().unwrap_or("Python 操作失败").into())
        } else {
            Ok(response["result"].clone())
        }
    }
}

struct State {
    backend: Result<Arc<Backend>, String>,
    closed: AtomicBool,
}

fn confirm_update_start(app: &tauri::AppHandle) {
    let Some(path) = std::env::var_os("TOOLBOX_UPDATE_HEALTH_FILE").map(PathBuf::from) else {
        return;
    };
    let state = app.state::<State>();
    let backend = match &state.backend {
        Ok(backend) => Arc::clone(backend),
        Err(error) => {
            eprintln!("更新启动失败：{error}");
            return;
        }
    };
    let version = app.package_info().version.to_string();
    std::thread::spawn(move || {
        let result = (|| -> Result<(), String> {
            let reply = backend.request("health.startup", json!({}))?;
            if reply["version"].as_str() != Some(version.as_str()) || backend.is_disconnected() {
                return Err("Python 服务未确认当前版本".into());
            }
            let report = json!({ "version": version, "pid": std::process::id() });
            let temporary = path.with_extension("tmp");
            std::fs::write(&temporary, report.to_string()).map_err(|error| error.to_string())?;
            std::fs::rename(temporary, path).map_err(|error| error.to_string())
        })();
        if let Err(error) = result {
            eprintln!("更新启动确认失败：{error}");
        }
    });
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn shutdown_and_exit(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<State>() else {
        app.exit(0);
        return;
    };
    if state.closed.swap(true, Ordering::AcqRel) {
        return;
    }
    let backend = state.backend.clone();
    let handle = app.clone();
    std::thread::spawn(move || {
        if let Ok(backend) = backend {
            // A closing window must not interrupt a business write. The service
            // refuses shutdown until non-interruptible tasks have completed.
            loop {
                if backend.request("shutdown", json!({"cancel": true})).is_ok() {
                    break;
                }
                if backend.is_disconnected() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
        }
        handle.exit(0);
    });
}

fn dispatch_action(app: &tauri::AppHandle, action: &'static str) {
    match action {
        "activate" => show_main_window(app),
        "check_updates" => {
            show_main_window(app);
            let _ = app.emit("toolbox-check-updates", ());
        }
        "request_close" | "installer_close" => {
            if webview_pilot() {
                shutdown_and_exit(app);
            } else {
                let _ = app.emit("toolbox-close-requested", ());
            }
        }
        _ => {}
    }
}

fn notify_task(app: &tauri::AppHandle, name: &str, state: &str) {
    if webview_fixture()
        || app
            .get_webview_window("main")
            .is_some_and(|window| window.is_focused().unwrap_or(true))
    {
        return;
    }
    let status = match state {
        "succeeded" => "已完成",
        "failed" => "执行失败",
        "cancelled" => "已取消",
        _ => return,
    };
    let _ = app
        .notification()
        .builder()
        .title("电力工具箱")
        .body(format!("{name} · {status}"))
        .show();
}

#[tauri::command]
fn webview_pilot_config() -> Value {
    json!({
        "fixture": webview_fixture(),
        "replica": !webview_pilot(),
        "dev": cfg!(debug_assertions),
    })
}

#[tauri::command]
fn backend_connected(state: tauri::State<'_, State>) -> bool {
    state
        .backend
        .as_ref()
        .is_ok_and(|backend| !backend.is_disconnected())
}

#[tauri::command]
async fn webview_close(
    app: tauri::AppHandle,
    cancel: bool,
    restart: Option<bool>,
) -> Result<(), String> {
    if let Ok(backend) = app.state::<State>().backend.clone() {
        tauri::async_runtime::spawn_blocking(move || {
            if backend.is_disconnected() {
                return Ok(());
            }
            match backend.request("shutdown", json!({"cancel": cancel})) {
                Err(error) if !backend.is_disconnected() => Err(error),
                _ => Ok(()),
            }
        })
        .await
        .map_err(|error| error.to_string())??;
    }
    app.state::<State>().closed.store(true, Ordering::Release);
    if restart.unwrap_or(false) && cfg!(debug_assertions) {
        // Restart the development launcher as well: Tauri CLI tears down Vite
        // when its child exits, so app.restart() would reopen a blank WebView.
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap();
        std::fs::create_dir_all(root.join("logs")).map_err(|e| e.to_string())?;
        let log = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(root.join("logs/webview-restart.log"))
            .map_err(|e| e.to_string())?;
        let mut launcher = Command::new("/bin/zsh");
        launcher
            .arg("-c")
            .arg(
                "while kill -0 \"$1\" 2>/dev/null; do sleep 0.2; done; sleep 1; shift; exec \"$@\"",
            )
            .arg("toolbox-restart")
            .arg(std::process::id().to_string())
            .arg(root.join("00_启动/源码调试版.command"));
        if webview_fixture() {
            launcher.arg("--webview-ui-sample");
        }
        launcher
            .stdin(Stdio::null())
            .stdout(log.try_clone().map_err(|e| e.to_string())?)
            .stderr(log)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn backend_call(
    method: String,
    params: Value,
    state: tauri::State<'_, State>,
) -> Result<Value, String> {
    let backend = state.backend.clone()?;
    tauri::async_runtime::spawn_blocking(move || backend.request(&method, params))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_path(path: String, app: tauri::AppHandle) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !path.exists() {
        return Err("文件或目录不存在".into());
    }
    if !path.is_dir()
        && ![
            "xlsx", "pdf", "png", "docx", "html", "txt", "md", "json", "dmg",
        ]
        .contains(
            &path
                .extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_lowercase()
                .as_str(),
        )
    {
        return Err("不支持直接打开此类文件".into());
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if args.iter().any(|arg| arg == "--show-updater") {
                dispatch_action(app, "check_updates");
            } else if args.iter().any(|arg| arg == "--quit") {
                dispatch_action(app, "installer_close");
            } else {
                dispatch_action(app, "activate");
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let backend = Backend::launch(app.handle());
            app.manage(State {
                backend,
                closed: AtomicBool::new(false),
            });
            if let Some(window) = app.get_webview_window("main") {
                let title = if webview_sample() {
                    "电力工具箱 · WebView 离线样例"
                } else if cfg!(debug_assertions) && !webview_pilot() {
                    "电力工具箱 · 源码调试版"
                } else {
                    "电力工具箱"
                };
                let _ = window.set_title(title);
            }
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);
            let commands =
                MenuItem::with_id(app, "commands", "查找工具或操作…", true, Some("Cmd+K"))?;
            let tools = Submenu::with_items(app, "工具", true, &[&commands])?;
            let main_menu = Menu::default(app.handle())?;
            main_menu.append(&tools)?;
            app.set_menu(main_menu)?;
            let open = MenuItem::with_id(app, "open", "打开工具箱", true, None::<&str>)?;
            let update = MenuItem::with_id(app, "update", "检查更新", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出工具箱", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &update, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("电力工具箱")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => dispatch_action(app, "activate"),
                    "update" => dispatch_action(app, "check_updates"),
                    "quit" => dispatch_action(app, "request_close"),
                    _ => {}
                })
                .build(app)?;
            show_main_window(app.handle());
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "commands" {
                let _ = app.emit("toolbox-commands", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            backend_call,
            backend_connected,
            open_path,
            webview_pilot_config,
            webview_close
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                dispatch_action(window.app_handle(), "request_close");
            }
        })
        .build(tauri::generate_context!())
        .expect("无法启动电力工具箱")
        .run(|app, event| {
            if matches!(&event, tauri::RunEvent::Ready) {
                #[cfg(target_os = "macos")]
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
                confirm_update_start(app);
            }
            if let Some(state) = app.try_state::<State>() {
                match event {
                    #[cfg(target_os = "macos")]
                    tauri::RunEvent::Reopen { .. } => dispatch_action(app, "activate"),
                    tauri::RunEvent::ExitRequested { api, .. } => {
                        if !state.closed.load(Ordering::Acquire) {
                            api.prevent_exit();
                            dispatch_action(app, "request_close");
                        }
                    }
                    tauri::RunEvent::Exit => {
                        if let Ok(backend) = &state.backend {
                            let _ = backend.child.lock().unwrap().try_wait();
                        }
                    }
                    _ => {}
                }
            }
        });
}

#[cfg(test)]
mod service_tests;
