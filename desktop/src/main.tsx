import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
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
  const [config, setConfig] = useState<HostConfig | null>(null);
  useEffect(() => {
    void invoke<HostConfig>("webview_pilot_config")
      .then((value) =>
        setConfig(value ?? { fixture: false, replica: true, dev: false }),
      )
      .catch(() => setConfig({ fixture: false, replica: true, dev: false }));
    const unlisten = listen<string>("backend-error", ({ payload }) =>
      setError(payload),
    );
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
      hostError={error}
    />
  );
}

createRoot(document.getElementById("root")!).render(<ApplicationHost />);
