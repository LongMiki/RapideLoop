import './boot.css';

export function BootScreen() {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <div className="boot-mark" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="boot-copy">
        <strong>RapideLoop</strong>
        <span>正在载入双塔空间数据…</span>
      </div>
    </div>
  );
}

export function BootError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof Error ? error.message : '未知错误';
  return (
    <div className="boot-screen boot-error" role="alert">
      <div className="boot-copy">
        <strong>空间数据未能加载</strong>
        <span>请确认 Node 地图服务正在运行，然后重试。</span>
        <code>{message}</code>
        <button type="button" onClick={onRetry}>重新加载</button>
      </div>
    </div>
  );
}
