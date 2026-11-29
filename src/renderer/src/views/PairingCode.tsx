// The one-time sign-in code T3Annotate makes while signing in to T3 Code. T3's approval page asks
// for it when the browser isn't signed in to T3; it's already on the clipboard.
import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "~/lib/utils";

interface Pairing {
  code: string;
  expiresAt: string | null;
}

export function usePairingCode(): Pairing | null {
  const [code, setCode] = useState<Pairing | null>(null);
  useEffect(() => window.t3annotate.on("t3:pairingCode", (c) => setCode((c as Pairing | null) ?? null)), []);
  return code;
}

export function PairingCode({ pairing, className }: { pairing: Pairing; className?: string }) {
  const [copied, setCopied] = useState(true);
  const until = pairing.expiresAt
    ? new Date(pairing.expiresAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : null;
  return (
    <div className={cn("flex items-center gap-3 rounded-lg bg-foreground/[0.04] px-3 py-2", className)}>
      <div className="min-w-0 flex-1 text-xs text-muted-foreground">
        If T3's page asks for a <span className="text-foreground">sign-in code</span>, paste this one
        {copied ? " (it's on your clipboard)" : ""}. {until ? `Works until ${until}.` : ""}
      </div>
      <button
        type="button"
        title="Copy the code"
        onClick={() => {
          void window.t3annotate.invoke("clipboard:write", pairing.code);
          setCopied(true);
        }}
        className="flex shrink-0 items-center gap-2 rounded-md border border-input bg-background px-2.5 py-1 font-mono text-sm tracking-wider tabular-nums transition-colors hover:bg-accent"
      >
        {pairing.code}
        {copied ? <CheckIcon className="size-3.5 text-success-foreground" /> : <CopyIcon className="size-3.5 text-muted-foreground" />}
      </button>
    </div>
  );
}
