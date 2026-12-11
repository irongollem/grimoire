-- `storage_stems_in_use` gets its own statement timeout (#1422).
--
-- The function reads every text, JSON and array column in `public` (about 1,450 on production, 10 Dec 2026). With the
-- pages in memory that takes 1.8 s; cold it took 8.4 s for 13 stems, because the work is reading the tables, not
-- matching the stems. The nightly drain is exactly the cold case, so its first call each night hit the 8 s
-- statement_timeout every API call inherits from `authenticator` and failed ("canceling statement due to statement
-- timeout" in Sentry), leaving the whole queue in place.
--
-- PostgREST applies a function's own `statement_timeout` setting to the call, so this one function gets 60 s, the most
-- an API call may have, without widening the timeout of every other service-role request. The drain's 100 s budget
-- already allows for a slow call per bucket. `create or replace` drops a function's settings unless it repeats them,
-- so `storage_release_registry.test.sql` pins this one.
--
-- One Fact, One Place: no table or column; this changes a setting of an existing function.

alter function public.storage_stems_in_use(text[]) set statement_timeout = '60s';
