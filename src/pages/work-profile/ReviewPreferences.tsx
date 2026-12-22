import { Link } from "react-router-dom";
import { limit, periods, tally } from "../copilot/review-memory";
import { useReviewMemory } from "../copilot/useReviewMemory";

const names = { morning: "Morning", afternoon: "Afternoon", night: "Evening & night" };
const preferences = { prefer: "Preferred", avoid: "Avoid if possible", neutral: "No preference" };

export function ReviewPreferences({ userId }: { userId: string }) {
  const { state, problem, reload } = useReviewMemory(userId);
  return (
    <section className="wp-card wp-preferences" aria-labelledby="review-preferences">
      <div className="wp-card__head">
        <h2 className="wp-card__eyebrow" id="review-preferences">Rescheduling preferences</h2>
        <Link to="/copilot">Manage in Copilot ↗</Link>
      </div>
      {problem ? (
        <p role="status">Couldn’t load your preferences. <button type="button" onClick={() => void reload()}>Retry</button></p>
      ) : !state ? <p role="status">Loading preferences…</p> : !state.enabled ? (
        <p>Memory is off. Turn it on in Copilot to use your feedback when moving tasks.</p>
      ) : (
        <>
          <p>Across all projects · {state.votes.length} of {limit} recent decisions · Independent of the filters below</p>
          <div className="wp-preferences__periods">
            {periods.map(period => {
              const { yes, no, preference } = tally(state.votes, period);
              return (
                <div key={period}>
                  <strong>{names[period]}</strong>
                  <span>{preferences[preference]}</span>
                  <small>{yes} accepted · {no} marked unsuitable</small>
                </div>
              );
            })}
          </div>
          <p>When one choice leads by at least two votes, Copilot favors or avoids that time of day when suggesting another slot on the same day. These choices do not change your duration estimates.</p>
        </>
      )}
    </section>
  );
}
