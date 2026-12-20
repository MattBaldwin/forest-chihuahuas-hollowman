import { useEffect, useState } from 'react';
import { useComms } from '../../../comms/comms-store';
import styles from './comms.module.css';

/** How long a refusal hint stays, ms. */
const NOTICE_MS = 2600;

/** Player-facing text for the authority's comms refusals. */
export const COMMS_NOTICES: Readonly<Record<string, string>> = {
  RATE_LIMITED: 'Slow down a moment.',
  DUPLICATE_MESSAGE: 'You just said that.',
  EMPTY_MESSAGE: 'Nothing to send.',
  OUT_OF_RANGE: 'Too far away to ping.',
  NOT_IN_GAME: 'Pings work once the game starts.',
  UNKNOWN_PING_TYPE: 'Can’t ping there.',
  INVALID_POSITION: 'Can’t ping there.',
  CANNOT_AIM: 'Can’t ping there.',
};

export function commsNoticeText(reason: string): string {
  return COMMS_NOTICES[reason] ?? 'Not available right now.';
}

/** A short hint when the authority refuses this player's chat message or ping. */
export function CommsNotice({ placement }: { placement: 'inline' | 'hud' }) {
  const notice = useComms((s) => s.notice);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!notice) return;
    setVisible(true);
    const id = setTimeout(() => setVisible(false), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);
  if (!notice || !visible) return null;
  return (
    <div
      className={placement === 'hud' ? styles.noticeHud : styles.noticeInline}
      role="status"
      data-testid="comms-notice"
      data-reason={notice.reason}
    >
      {commsNoticeText(notice.reason)}
    </div>
  );
}
