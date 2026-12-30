// Pictures above the column heads of the master/replica table comparison. Decorative: the text
// under each one says the same. The lights take --led from the pair's result; an unknown result is grey.

const box = { width: 64, height: 56, viewBox: "0 0 64 56", "aria-hidden": true } as const;

const Shadow = ({ rx }: { rx: number }) => <ellipse cx="32" cy="52" rx={rx} ry="3" fill="#dfe8e5" />;

const Led = ({ cx, cy }: { cx: number; cy: number }) => <circle className="rb-pic-led" cx={cx} cy={cy} r="2.4" stroke="#fff" strokeWidth="0.8" />;

export function TablePicture() {
  return (
    <svg {...box}>
      <Shadow rx={23} />
      <rect x="10" y="7" width="44" height="40" rx="4" fill="#fff" stroke="var(--teal)" strokeWidth="2" />
      <path d="M10 11a4 4 0 0 1 4-4h36a4 4 0 0 1 4 4v7H10z" fill="var(--teal)" />
      <path d="M10 27.5h44M10 37h44M25 18v29" stroke="var(--rule-strong)" strokeWidth="1.6" />
    </svg>
  );
}

export function DatabasePicture() {
  return (
    <svg {...box}>
      <Shadow rx={21} />
      <path d="M14 11v32c0 4 8 7 18 7s18-3 18-7V11z" fill="var(--teal)" />
      <path d="M14 22c0 4 8 7 18 7s18-3 18-7M14 33c0 4 8 7 18 7s18-3 18-7" fill="none" stroke="var(--teal-wash)" strokeWidth="1.8" />
      <ellipse cx="32" cy="11" rx="18" ry="7" fill="#7fd1a0" stroke="var(--teal)" strokeWidth="1.8" />
    </svg>
  );
}

function ServerPicture() {
  return (
    <svg {...box}>
      <Shadow rx={24} />
      {[4, 19, 34].map((y) => (
        <g key={y}>
          <rect x="10" y={y} width="44" height="13" rx="3" fill="var(--teal-deep)" />
          <rect x="11.5" y={y + 1.5} width="41" height="4" rx="2" fill="#1d5654" />
          <Led cx={17} cy={y + 8.5} />
          <path d={`M36 ${y + 8.5}h13`} stroke="#7fa7a1" strokeWidth="2" strokeDasharray="2 1.6" />
        </g>
      ))}
    </svg>
  );
}

function CloudPicture() {
  return (
    <svg {...box}>
      <Shadow rx={22} />
      <path d="M17 40h31a11 11 0 0 0 1.6-21.9A17 17 0 0 0 17 15.5 12.4 12.4 0 0 0 17 40z" fill="#cfe4e0" stroke="var(--teal)" strokeWidth="2" />
      <rect x="21" y="23" width="23" height="9" rx="2.5" fill="var(--teal-deep)" />
      <Led cx={26} cy={27.5} />
      <path d="M32 27.5h8" stroke="#7fa7a1" strokeWidth="2" strokeDasharray="2 1.6" />
    </svg>
  );
}

export const ReplicaPicture = ({ kind }: { kind: "server" | "cloud" }) => (kind === "cloud" ? <CloudPicture /> : <ServerPicture />);
