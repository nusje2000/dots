export type Activity = { at: Date; bucket: string; kind: string; title: string; conversation?: string };
export type Session = [Activity, ...Activity[]];
export type Options = { eveningFrom: number | null };

const SESSION_GAP_MINUTES = 45;
const LEAD_IN_MINUTES = 15;
const LONG_GAP_MINUTES = 90;
const DAY_STARTS_AT_HOUR = 5;

const pad = (value: number) => String(value).padStart(2, "0");

export const isoDate = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

export const clock = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;

export const workday = (at: Date) =>
  isoDate(new Date(at.getFullYear(), at.getMonth(), at.getDate() - (at.getHours() < DAY_STARTS_AT_HOUR ? 1 : 0)));

export const minutesBetween = (from: Activity, to: Activity) => (to.at.getTime() - from.at.getTime()) / 60_000;

const isEvening = (at: Date, { eveningFrom }: Options) =>
  eveningFrom !== null && (at.getHours() >= eveningFrom || at.getHours() < DAY_STARTS_AT_HOUR);

const belongsTo = (session: Session, next: Activity, options: Options) => {
  const last = session.at(-1) ?? session[0];
  return (
    workday(last.at) === workday(next.at) &&
    (minutesBetween(last, next) <= SESSION_GAP_MINUTES || isEvening(last.at, options))
  );
};

export const toSessions = (activities: Activity[], options: Options): Session[] =>
  activities
    .toSorted((a, b) => a.at.getTime() - b.at.getTime())
    .reduce<Session[]>((sessions, activity) => {
      const current = sessions.at(-1);
      return current && belongsTo(current, activity, options)
        ? [...sessions.slice(0, -1), [...current, activity]]
        : [...sessions, [activity]];
    }, []);

export const minutesPerBucket = (sessions: Session[]): Map<string, number> =>
  sessions
    .flatMap((session) =>
      session.map((activity, index) => {
        const previous = session[index - 1];
        return { bucket: activity.bucket, minutes: previous ? minutesBetween(previous, activity) : LEAD_IN_MINUTES };
      }),
    )
    .reduce(
      (totals, { bucket, minutes }) => totals.set(bucket, (totals.get(bucket) ?? 0) + minutes),
      new Map<string, number>(),
    );

export const longGaps = (sessions: Session[]): string[] =>
  sessions.flatMap((session) =>
    session.flatMap((activity, index) => {
      const previous = session[index - 1];
      return previous && minutesBetween(previous, activity) > LONG_GAP_MINUTES
        ? [`${clock(previous.at)}-${clock(activity.at)}`]
        : [];
    }),
  );

export const formatMinutes = (minutes: number) => {
  const rounded = Math.floor(minutes / 15) * 15;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return [hours > 0 ? `${hours}h` : "", rest > 0 ? `${rest}m` : ""].join("") || "0m";
};
