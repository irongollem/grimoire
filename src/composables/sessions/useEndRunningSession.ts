import { ref } from "vue";
import { useRouter } from "vue-router";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { sessionRecapRoute } from "@/lib/sessions/sessionRoutes";

/**
 * The question and the two ways of ending behind `SessionEndDialog` (#1437), shared by the live chip and the
 * dashboard widget. Ending is only ever one of the dialog's choices; the recap opens only once the end went through,
 * and a failed end leaves the question open (the failure is toasted by `endSession`).
 */
export function useEndRunningSession() {
  const router = useRouter();
  const { session, pending, endSession } = useSessionActions();
  const endOpen = ref(false);

  async function endPlain() {
    if (await endSession()) endOpen.value = false;
  }

  async function endWithRecap() {
    const ended = session.value;
    if (!ended || !(await endSession())) return;
    endOpen.value = false;
    await router.push(sessionRecapRoute(ended.id, ended.recap_note_id));
  }

  return { endOpen, pending, endPlain, endWithRecap };
}
