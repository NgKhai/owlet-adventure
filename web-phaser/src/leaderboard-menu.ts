import { loadLeaderboard } from './leaderboard.ts';

const openButton = document.querySelector<HTMLButtonElement>('#open-leaderboard')!;
const dialog = document.querySelector<HTMLDialogElement>('#leaderboard')!;
const status = document.querySelector<HTMLParagraphElement>('#leaderboard-status')!;
const table = document.querySelector<HTMLTableElement>('#leaderboard-table')!;
const rows = table.tBodies[0];
let request = 0;

openButton.addEventListener('click', async () => {
  if (dialog.open) return;
  const current = ++request;
  table.hidden = true;
  rows.replaceChildren();
  status.textContent = 'Loading leaderboard…';
  dialog.showModal();

  try {
    const board = await loadLeaderboard('level-01', 1, 10);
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
});

document.querySelector('#close-leaderboard')!.addEventListener('click', () => dialog.close());

// Keep Phaser's window-level input listeners out of the modal.
for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchcancel']) {
  dialog.addEventListener(type, event => event.stopPropagation());
}
