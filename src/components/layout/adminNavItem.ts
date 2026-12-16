import { IconShieldCheck } from "@/lib/icons";
import type { NavItem } from "@/lib/nav";

/** Not in the nav registry: only an app admin is offered it, and Look up is not. */
export const ADMIN: NavItem = { label: "Admin", to: "/admin", icon: IconShieldCheck, description: "App administration" };
