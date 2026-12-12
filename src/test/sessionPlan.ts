/** The plan columns of a `campaign_sessions` fixture row that was never planned. Spread it into a fixture. */
export const NO_PLAN = {
  scheduled_on: null,
  scheduled_time: null,
  duration_minutes: null,
  schedule_status: null,
  replaces_date: null,
  min_attendance: null,
  schedule_note: null,
} as const;
