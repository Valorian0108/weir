import { ago } from "../lib/format";
import type { KeeperView } from "../lib/types";
import { Chip } from "./ui";

export function KeeperCard({ keeper }: { keeper: KeeperView }) {
  return (
    <section className="card keeper-card">
      <div className="card-head">
        <span className="eyebrow">Keeper</span>
        <Chip tone={keeper.online ? "green" : "gray"}>
          {keeper.online ? "Online" : "Offline"}
        </Chip>
      </div>
      <p className="keeper-sub">
        {keeper.online
          ? `Last check ${ago(keeper.lastTick)}. Two checks confirm a breach.`
          : "The keeper process is not running. The app still reads the chain."}
      </p>

      {keeper.log.length === 0 ? (
        <p className="hint">No keeper events yet.</p>
      ) : (
        <div className="keeper-list">
          {[...keeper.log].reverse().map((entry, index) => (
            <div className="keeper-row" key={`${entry.at}-${index}`}>
              <span className="keeper-time">
                {new Date(entry.at).toLocaleTimeString("en-GB", { hour12: false })}
              </span>
              <span className={`keeper-dot keeper-dot-${entry.level}`} aria-hidden="true" />
              <span className="keeper-message">{entry.message}</span>
            </div>
          ))}
        </div>
      )}

      {!keeper.online && <p className="fineprint">Start it with npm run keeper.</p>}
    </section>
  );
}