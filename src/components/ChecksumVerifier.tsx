import React, { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import { ThemePalette } from "../themes";

interface ChecksumVerifierProps {
  filePath: string;
  theme: ThemePalette;
}

export const ChecksumVerifier: React.FC<ChecksumVerifierProps> = ({ filePath, theme }) => {
  const [hash, setHash] = useState<string | null>(null);
  const [expected, setExpected] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHash(null);
    setExpected("");
    setError(null);
  }, [filePath]);

  const handleCompute = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<string>("compute_file_sha256", { path: filePath });
      setHash(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const normalizedExpected = expected.trim().toLowerCase();
  const hasComparison = Boolean(hash && normalizedExpected.length > 0);
  const isMatch = hasComparison && hash === normalizedExpected;

  return (
    <div
      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
      className="p-2.5 rounded-md border space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
          <ShieldCheck size={13} style={{ color: theme.accent }} />
          <span>SHA-256 Integrity Check</span>
        </div>
        <button
          onClick={handleCompute}
          disabled={loading}
          style={{
            backgroundColor: theme.btnSecondaryBg,
            borderColor: theme.border,
            color: theme.textPrimary,
          }}
          className="px-2.5 py-1 rounded border text-[11px] font-medium disabled:opacity-50"
        >
          {loading ? "Computing..." : hash ? "Recompute" : "Compute SHA-256"}
        </button>
      </div>

      {error && <div className="text-[11px] text-red-500">{error}</div>}

      {hash && (
        <div className="space-y-1.5">
          <div
            style={{ backgroundColor: theme.inputBg, borderColor: theme.border }}
            className="px-2 py-1 rounded border font-mono text-[10.5px] break-all select-all"
          >
            {hash}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
              placeholder="Paste expected SHA-256 to compare..."
              style={{
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
              className="flex-1 px-2 py-1 rounded border text-[11px] font-mono outline-none"
            />
            {hasComparison && (
              <span
                className={`flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                  isMatch ? "text-emerald-500" : "text-red-500"
                }`}
              >
                {isMatch ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                {isMatch ? "Match" : "Mismatch"}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
