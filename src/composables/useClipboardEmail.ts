import { onBeforeUnmount, ref } from 'vue';

export const CONTACT_EMAIL = 'dahdxr@gmail.com';

export function useClipboardEmail() {
  const emailCopied = ref(false);
  const liveMessage = ref('');
  let resetTimer: number | null = null;

  const clearTimer = () => {
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const handleEmailClick = async (event: MouseEvent): Promise<void> => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0 ||
      !navigator.clipboard?.writeText
    ) {
      return;
    }

    event.preventDefault();
    // Release pointer-triggered focus so mouse clicks never leave a persistent focus ring or capture Space
    if (event.detail > 0 && event.currentTarget instanceof HTMLElement) {
      event.currentTarget.blur();
    }
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      clearTimer();
      emailCopied.value = true;
      liveMessage.value = 'Email copied to clipboard';
      resetTimer = window.setTimeout(() => {
        emailCopied.value = false;
        liveMessage.value = '';
        resetTimer = null;
      }, 1800);
    } catch {
      window.location.href = `mailto:${CONTACT_EMAIL}`;
    }
  };

  onBeforeUnmount(clearTimer);

  return {
    emailCopied,
    liveMessage,
    handleEmailClick,
  };
}
