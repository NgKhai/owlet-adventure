import { loadLeaderboard } from './leaderboard.ts';
import { campaignLevels } from './progress.ts';

const openButton = document.querySelector<HTMLButtonElement>('#open-leaderboard')!;
const dialog = document.querySelector<HTMLDialogElement>('#leaderboard')!;
const level = document.querySelector<HTMLSelectElement>('#leaderboard-level')!;
const status = document.querySelector<HTMLParagraphElement>('#leaderboard-status')!;
const table = document.querySelector<HTMLTableElement>('#leaderboard-table')!;
const rows = table.tBodies[0];
let request = 0;

campaignLevels.forEach((levelId, index) => level.add(new Option(`Level ${index + 1}`, levelId)));

openButton.addEventListener('click', () => {
  if (dialog.open) return;
  level.selectedIndex = 0;
  dialog.showModal();
  void refreshLeaderboard();
});
level.addEventListener('change', () => { void refreshLeaderboard(); });

async function refreshLeaderboard(): Promise<void> {
  const current = ++request;
  const levelId = level.value;
  table.hidden = true;
  rows.replaceChildren();
  status.textContent = 'Loading leaderboard…';
  table.setAttribute('aria-label', `${level.selectedOptions[0].text} top times`);

  try {
    const board = await loadLeaderboard(levelId, 1, 10);
    if (!dialog.open || current !== request) return;
    if (board.entries.length === 0) {
      status.textContent = 'No times recorded yet.';
      return;
    }

    for (const entry of board.entries) {
      const row = rows.insertRow();
      row.insertCell().textContent = String(entry.rank);
      row.insertCell().textContent = `#${entry.accountId.slice(-8)}`;
      row.insertCell().textContent = `${(entry.bestDurationMs / 1000).toFixed(3)} s`;
    }
    status.textContent = '';
    table.hidden = false;
  } catch {
    if (dialog.open && current === request) status.textContent = 'Leaderboard is unavailable. Close and try again.';
  }
}

document.querySelector('#close-leaderboard')!.addEventListener('click', () => dialog.close());

// Keep Phaser's window-level input listeners out of the modal.
for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchcancel']) {
  dialog.addEventListener(type, event => event.stopPropagation());
}
