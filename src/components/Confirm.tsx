"use client";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

type Ask = (title: string, rows: string[], opts?: { force?: boolean }) => Promise<boolean>;
const Ctx = createContext<Ask>(async () => true);

/** 주문 전 확인 모달. enabled가 꺼져 있으면 바로 통과합니다(force면 항상 묻습니다). */
export function ConfirmProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [req, setReq] = useState<{ title: string; rows: string[] } | null>(null);
  const resolver = useRef<(ok: boolean) => void>(() => {});

  const ask = useCallback<Ask>(
    (title, rows, opts) => {
      if (!enabled && !opts?.force) return Promise.resolve(true);
      return new Promise((resolve) => {
        resolver.current = resolve;
        setReq({ title, rows });
      });
    },
    [enabled],
  );

  const done = (ok: boolean) => {
    setReq(null);
    resolver.current(ok);
  };

  return (
    <Ctx.Provider value={ask}>
      {children}
      {req && (
        <div className="modal-back" onMouseDown={() => done(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-title">{req.title}</div>
            <div className="modal-rows">
              {req.rows.map((r, i) => (
                <div key={i}>{r}</div>
              ))}
            </div>
            <div className="row">
              <button onClick={() => done(false)}>취소</button>
              <button className="primary" autoFocus onClick={() => done(true)}>
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export const useConfirm = () => useContext(Ctx);
