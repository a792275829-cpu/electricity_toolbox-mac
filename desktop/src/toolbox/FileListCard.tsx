import type { ReactNode } from "react";
import { Button } from "./controls";
import { Icon } from "./icons";

export function FileListCard({
  paths,
  extensions,
  choose,
  chooseLabel = "添加文件",
  remove,
  clear,
  disabled,
  actions,
}: {
  paths: string[];
  extensions: string[];
  choose: () => void;
  chooseLabel?: string;
  remove: (path: string) => void;
  clear: () => void;
  disabled: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="file-list-card" data-drop-field="files">
      {paths.length ? (
        <>
          <div className="table-toolbar">
            <span className="badge" role="status">
              {paths.length} 个文件
            </span>
            <span className="toolbar-spacer" />
            {actions}
            <Button
              data-field="files"
              icon={<Icon name="plus" size={14} />}
              disabled={disabled}
              run={choose}
            >
              {chooseLabel}
            </Button>
            <Button variant="quiet" disabled={disabled} run={clear}>
              清空列表
            </Button>
          </div>
          <ul className="file-list-rows" aria-label="待处理文件">
            {paths.map((path) => {
              const parts = path.split("/").filter(Boolean);
              const name = parts.pop() ?? path;
              return (
                <li key={path} title={path}>
                  <Icon name="file" />
                  <span className="file-list-name">
                    <strong>{name}</strong>
                    <small className="muted">{parts.slice(-2).join("/")}</small>
                  </span>
                  <Button
                    variant="quiet"
                    icon={<Icon name="x" size={14} />}
                    aria-label={`移除 ${name}`}
                    disabled={disabled}
                    run={() => remove(path)}
                  >
                    {null}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <Button
            className="file-dropzone"
            data-field="files"
            aria-label={chooseLabel}
            icon={<Icon name="upload" />}
            disabled={disabled}
            run={choose}
          >
            <span>拖入文件到此处，或点击添加</span>
            <small className="muted">
              {extensions.map((ext) => `.${ext}`).join(" / ")}
            </small>
          </Button>
          {actions && <div className="table-toolbar">{actions}</div>}
        </>
      )}
    </div>
  );
}
