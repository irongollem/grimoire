import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { beforeEach, describe, expect, it } from "vitest";
import ChatButton from "@/components/layout/ChatButton.vue";
import { useAppUiStore } from "@/stores/ui/app";

beforeEach(() => setActivePinia(createPinia()));

describe("ChatButton", () => {
  // Bug caught: a full screen's Chat button that neither opens nor shuts the chat, or never says a message waits.
  it("toggles the chat and marks it while something is unread", async () => {
    const appUi = useAppUiStore();
    const w = mount(ChatButton);
    expect(w.find('[data-testid="chat-unread"]').exists()).toBe(false);

    appUi.chatHasUnread = true;
    await nextTick();
    expect(w.find('[data-testid="chat-unread"]').exists()).toBe(true);
    expect(w.get("button").attributes("aria-label")).toBe("Chat, unread messages");

    await w.get("button").trigger("click");
    expect(appUi.chatOpen).toBe(true);
    await w.get("button").trigger("click");
    expect(appUi.chatOpen).toBe(false);
  });
});
