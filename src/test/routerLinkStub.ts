import { defineComponent, h, type PropType } from "vue";
import type { RouteLocationRaw } from "vue-router";

/**
 * A `RouterLink` for tests that mock `vue-router`: an `<a>` around its slot, with `href` taken from `to`.
 *
 * It has to be a real component with a render function, never a `{ template: "<a>…" }` object. `AppButton :to`
 * hands the `RouterLink` it imports to reka-ui's `Primitive` as `as`, and since reka-ui 2.12 `Primitive` refuses
 * a template-only object and renders a `div` instead, so a link stubbed that way loses its `<a>` and its `href`.
 *
 * Pass `href` when a test reads something other than a string `to` (a route object's query, say).
 */
export function routerLinkStub(href: (to: RouteLocationRaw) => string | undefined = (to) => (typeof to === "string" ? to : undefined)) {
  return defineComponent({
    name: "RouterLink",
    props: { to: { type: [String, Object] as PropType<RouteLocationRaw>, default: "" } },
    setup(props, { slots }) {
      return () => h("a", { href: href(props.to) }, slots.default?.());
    },
  });
}

export const RouterLinkStub = routerLinkStub();
