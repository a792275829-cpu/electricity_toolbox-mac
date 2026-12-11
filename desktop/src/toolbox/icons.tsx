const paths = {
  info: "M8 7v4m0-6v.1M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  folder: "M2 4h5l1 2h6v7H2Z",
  file: "M4 2h5l3 3v9H4Zm5 0v4h3",
  upload:
    "M5 12H4a3 3 0 0 1 0-6 4 4 0 0 1 7-1 3.5 3.5 0 0 1 1 7h-1M8 14V8m-2 2 2-2 2 2",
  copy: "M6 6h7v8H6ZM10 3H3v8",
  check: "m3 8 3 3 7-7",
  x: "m4 4 8 8m0-8-8 8",
  trash: "M3 4h10M6 4V2h4v2m2 0-1 10H5L4 4m3 3v4m2-4v4",
  play: "m5 3 8 5-8 5Z",
  stop: "M4 4h8v8H4Z",
  terminal: "m2 4 4 4-4 4m6 0h6",
  chevron: "m4 6 4 4 4-4",
  search: "M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 4 4",
  external: "M8 3h5v5m0-5L7 9m5 1v3H3V4h3",
  plus: "M8 3v10M3 8h10",
  duplicate: "M6 6h7v8H6Zm4-3H3v8m5-1h3m-1.5-1.5v3",
  up: "M8 13V3m-4 4 4-4 4 4",
  down: "M8 3v10m-4-4 4 4 4-4",
  warning: "M8 2 1 14h14ZM8 6v3m0 2v.1",
  error: "M8 5v4m0 2v.1M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  success: "m5 8 2 2 4-4m3 2a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
};

export function Icon({
  name,
  size = 16,
}: {
  name: keyof typeof paths;
  size?: 14 | 16;
}) {
  return (
    <svg
      aria-hidden="true"
      data-icon={name}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
