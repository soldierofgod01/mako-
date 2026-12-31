-- Applied 24 Dec 2026 (as book_heat_res_t_idx_20261224 and liq_map_hist_t_idx_20261224).
-- Every heatmap save also deletes rows past retention. Neither table had an index that leads with
-- time, so each save searched much of the table (~3 s) and timed out.
create index if not exists book_heat_res_t_idx on public.book_heat (res, t);
create index if not exists liq_map_hist_t_idx on public.liq_map_hist (t);
