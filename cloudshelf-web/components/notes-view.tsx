import { type FormEvent } from "react";
import { BookOpen } from "lucide-react";

import { type LibraryNote } from "../lib/cloudshelf-api";
import { formatNoteTime, type FolderItem } from "../lib/cloudshelf-ui";

type NotesViewProps = {
  noteError: string | null;
  noteValue: string;
  notesLoaded: boolean;
  onNoteChange: (value: string) => void;
  onNoteSubmit: (event: FormEvent<HTMLFormElement>) => void;
  scopedNotes: LibraryNote[];
  selectedFolder: FolderItem;
};

export function NotesView({
  noteError,
  noteValue,
  notesLoaded,
  onNoteChange,
  onNoteSubmit,
  scopedNotes,
  selectedFolder
}: NotesViewProps) {
  return (
    <div className="conversation-home" aria-label="메모">
      <section className="conversation-panel notes-panel">
        <div className="conversation-title">
          <div>
            <p>Notes</p>
            <h2>{selectedFolder.name} 메모</h2>
          </div>
        </div>

        <form className="note-composer" onSubmit={onNoteSubmit}>
          <textarea
            aria-label="메모 입력"
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="발표에서 강조할 점, 다시 볼 개념, 질문 후보를 적어두기"
            value={noteValue}
          />
          <button disabled={!noteValue.trim()} type="submit">
            메모 저장
          </button>
        </form>

        {noteError && <p className="panel-alert">{noteError}</p>}

        <div className="note-list">
          {scopedNotes.length ? (
            scopedNotes.map((note) => (
              <article className="note-card" key={note.noteId}>
                <p>{note.body}</p>
                <small>{formatNoteTime(note.createdAt)}</small>
              </article>
            ))
          ) : (
            <div className="panel-empty">
              <BookOpen size={22} aria-hidden="true" />
              <strong>{notesLoaded ? "저장된 메모가 없어요" : "메모를 불러오는 중"}</strong>
              <p>자료를 보다가 남길 생각을 가볍게 적어두면 발표와 복습 때 바로 꺼낼 수 있어요.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
