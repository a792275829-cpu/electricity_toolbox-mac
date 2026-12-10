import { useState } from "react";
import { Button, Modal } from "./controls";

export type Command = {
  id: string;
  label: string;
  keywords?: string;
  run: () => void;
};

export function Commands({
  entries,
  onClose,
}: {
  entries: Command[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const matches = entries.filter(({ label, keywords }) =>
    `${label} ${keywords ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  function select(command: Command) {
    onClose();
    command.run();
  }
  return (
    <Modal title="查找工具或操作" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (matches.length) select(matches[0]);
        }}
      >
        <input
          className="command-query"
          type="search"
          data-initial-focus
          aria-label="搜索工具或操作"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" || !matches.length) return;
            event.preventDefault();
            event.currentTarget
              .closest("form")
              ?.querySelector("button")
              ?.focus();
          }}
        />
        <ul className="command-results">
          {matches.map((command) => (
            <li key={command.id}>
              <Button className="quiet" run={() => select(command)}>
                {command.label}
              </Button>
            </li>
          ))}
        </ul>
        {!matches.length && <p role="status">没有匹配的工具或操作。</p>}
      </form>
    </Modal>
  );
}
