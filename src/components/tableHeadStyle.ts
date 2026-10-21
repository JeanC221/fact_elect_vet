/**
 * One look for the title row of every data table (queue, history, credit-note queue): darker than the page
 * (`cool-grey` #F4F6F8 almost disappeared under the filter bar), readable text, a 2 px rule underneath and a soft
 * shadow while it floats over scrolled rows. The sorted column gets one tone more (`SortableHeader`).
 */
export const THEAD_CLASS = "sticky top-0 z-10 bg-table-head shadow-[0_2px_4px_-2px_rgba(26,32,44,0.18)]";
export const THEAD_ROW_CLASS = "border-b-2 border-row-line";
export const TH_CLASS = "px-2.5 py-2.5 text-left align-middle text-[13px] font-semibold text-slate-text/80";
