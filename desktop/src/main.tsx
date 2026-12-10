import { Component, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { message } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import "./style.css";
import { OnlineEnergyPilot } from "./OnlineEnergyPilot";
import { ToolboxApp } from "./toolbox/ToolboxApp";

type HostConfig = {
  fixture: boolean;
  replica: boolean;
  dev: boolean;
};

function ApplicationHost() {
  const [error, setError] = useState("");
  const [errorDismissed, setErrorDismissed] = useState(false);
  const [config, setConfig] = useState<HostConfig | null>(null);
  useEffect(() => {
    void invoke<HostConfig>("webview_pilot_config")
      .then((value) =>
        setConfig(value ?? { fixture: false, replica: true, dev: false }),
      )
      .catch(() => setConfig({ fixture: false, replica: true, dev: false }));
    const unlisten = listen<string>("backend-error", ({ payload }) => {
      setError(payload);
      setErrorDismissed(false);
    });
    return () => {
      void unlisten.then((dispose) => dispose());
    };
  }, []);
  if (!config) return null;
  if (!config.replica) return <OnlineEnergyPilot fixture={config.fixture} />;
  return (
    <ToolboxApp
      sample={config.fixture}
      dev={config.dev}
      backendDisconnected={!!error}
      hostError={errorDismissed ? "" : error}
      dismissHostError={() => setErrorDismissed(true)}
    />
  );
}

async function closeFallback() {
  try {
    await invoke("webview_close", { cancel: false });
  } catch (error) {
    await message(String(error), { title: "无法退出", kind: "error" });
  }
}

function RenderFallback({ retry }: { retry: () => void }) {
  useEffect(() => {
    const unlisten = listen("toolbox-close-requested", () => { void closeFallback(); });
    return () => { void unlisten.then((dispose) => dispose()); };
  }, []);
  return (
    <main className="error">
      <p role="alert">界面加载失败。请重新加载界面，或退出后重新启动工具箱。</p>
      <button type="button" onClick={retry}>重新加载界面</button>
      <button type="button" onClick={() => { void closeFallback(); }}>退出工具箱</button>
    </main>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? <RenderFallback retry={() => this.setState({ failed: false })} />
      : this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary><ApplicationHost /></ErrorBoundary>,
);
