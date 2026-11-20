# Notes reader and editor

- Tapping a saved note card opens a full-screen reader, not an editor preview. Its title wraps, and the complete body is rendered by the existing native `ChatMarkdown` renderer. Ordinary pipe tables (including omitted outer pipes, alignment markers, rich cells and nested tables) use native grids with horizontal scrolling when needed. Fenced table examples remain code, not grids.
- Reading does not initialize or overwrite the per-backend recovery draft, toggle tasks, or queue note mutations. **Edit** explicitly enters the existing Markdown editor. Checklist interactions remain available in editor Preview only.
- **Edit** retains the note's opening revision. Background sync, offline queueing, recovery failures and conflict preservation remain owned by the existing Notes store/editor machinery.
- Editor **Save** or Back saves through the existing guarded durable local queue. Editing from a reader returns to that same note's reader. Confirmed **Discard** also returns to the reader without saving the draft. New notes and recovered drafts retain their existing return-to-list behavior.
- Back from an active visual table edit cancels only that table edit; the next Back saves/closes Markdown editing; reader Back returns to the existing list without saving. Rich or uneven tables remain source-edit-only to avoid destructive visual round trips.
- The reader shares the existing full-screen overlay registration, safe-area container and reduced-motion transition. No extra keyboard inset is applied to its non-input body. List/search/category/trash state stays in the screen rather than being replaced by reader state. Trash/restore remains available on list cards.

## Focused verification

From `apps/mobile`:

```sh
npx jest __tests__/notes-screen.test.tsx __tests__/note-tables.test.ts __tests__/chat-markdown.test.tsx __tests__/streaming-markdown.test.ts __tests__/markdown-layout.test.ts --runInBand --silent
npx tsc --noEmit
```

The real Notes screen tests cover card-to-reader native grid rendering, explicit Edit, draft creation/cleanup, reader/editor/table Back, Save/Discard, retained list identity during reading/editing, hidden-section recovery, unreadable recovery storage, fenced examples, Markdown variants and existing table editing. These are React Native renderer tests, not physical-device visual evidence; actual cutout, font scaling and swipe behavior still need Android validation.
