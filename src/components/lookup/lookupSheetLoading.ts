import { h } from "vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";

/** What stands where a sheet will be while its chunk is fetched. */
export const lookupSheetLoading = { render: () => h(ListSkeleton, { variant: "text", count: 3, columns: 1 }) };
