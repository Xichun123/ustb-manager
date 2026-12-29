import { Modal } from "../components/UI";
import {
  ClientDownloadContent,
  detectClientPlatform,
} from "../components/WebDownloadPrompt";

export function ClientDownloadDialog({ onClose }: { onClose: () => void }) {
  const platform =
    typeof navigator !== "undefined"
      ? detectClientPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0)
      : "other";

  return (
    <Modal onClose={onClose} size={440}>
      <ClientDownloadContent
        title="下载北科教务客户端"
        platform={platform}
        onClose={onClose}
      />
    </Modal>
  );
}
