const shortcuts = [
  ['Dashboard', [
    ['Alt + J', 'Next visible task and focus its comment box'],
    ['Alt + K', 'Previous visible task and focus its comment box'],
    ['Alt + N', 'Start a new task'],
    ['Ctrl + Enter', 'Submit the New task form'],
    ['Alt + P', 'Switch projects. Type to filter, then use ↑ or ↓ and Enter.'],
    ['Alt + R', 'Set the selected task to Ready for agent'],
    ['Hold Alt + R', 'Use ↑ or ↓ to choose a status. Press Enter to apply or press Esc to cancel.'],
  ]],
  ['Task review', [
    ['Enter', 'Send nonblank feedback and return the task to Ready for agent'],
    ['Shift + Enter', 'Insert a new line'],
    ['Ctrl / ⌘ + Enter', 'Open the Ready to merge confirmation'],
    ['Esc', 'Cancel and keep your draft'],
  ]],
  ['Search and editing', [
    ['Ctrl / ⌘ + P', 'Search tasks, tickets or ideas on the current page'],
    ['↑ / ↓', 'Move through search results, suggestions or task priorities'],
    ['Enter', 'Choose a result or suggestion, or post a comment in a comment box'],
    ['Shift + Enter', 'Start a new line in a comment'],
    ['Esc', 'Close search and return to editing, dismiss a menu or cancel a rename'],
  ]],
  ['Comment images', [
    ['← / →', 'Previous or next image'],
    ['Esc', 'Close the image viewer'],
  ]],
] as const;

export function ShortcutReference() {
  return (
    <section className="shortcut-reference" aria-labelledby="shortcut-heading">
      <h2 id="shortcut-heading">Keyboard shortcuts</h2>
      <p className="form-help">On Mac, use Option for Alt and Command (⌘) for search.</p>
      {shortcuts.map(([group, rows]) => (
        <div key={group}>
          <h3 className="form-label">{group}</h3>
          <dl>
            {rows.map(([keys, action]) => (
              <div key={keys}>
                <dt><kbd>{keys}</kbd></dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
