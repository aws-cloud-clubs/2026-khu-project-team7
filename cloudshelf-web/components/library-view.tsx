import { FilePlus2, FileText, Upload } from "lucide-react";

import { type FolderItem } from "../lib/cloudshelf-ui";
import { StatusIcon } from "./status-icon";

type LibraryViewProps = {
  libraryError: string | null;
  onUploadClick: () => void;
  selectedFolder: FolderItem;
};

export function LibraryView({ libraryError, onUploadClick, selectedFolder }: LibraryViewProps) {
  return (
    <div className="conversation-home" aria-label="자료함">
      <section className="conversation-panel library-panel">
        <div className="conversation-title">
          <div>
            <p>Library</p>
            <h2>{selectedFolder.name} 자료함</h2>
          </div>
          <button className="new-chat-button" onClick={onUploadClick} type="button">
            <Upload size={16} aria-hidden="true" />
            자료 추가
          </button>
        </div>

        {libraryError && <p className="panel-alert">{libraryError}</p>}

        {selectedFolder.documents.length ? (
          <div className="library-grid">
            {selectedFolder.documents.map((document) => (
              <article className="library-card" key={document.id}>
                <FileText size={18} aria-hidden="true" />
                <span>
                  <strong>{document.title}</strong>
                  <small>{document.meta}</small>
                </span>
                <StatusIcon status={document.status} size={16} />
              </article>
            ))}
          </div>
        ) : (
          <div className="panel-empty">
            <FilePlus2 size={22} aria-hidden="true" />
            <strong>아직 자료가 없어요</strong>
            <p>PDF, TXT, MD 파일을 올리면 S3에 저장하고 Worker가 천천히 읽어 둡니다.</p>
            <button onClick={onUploadClick} type="button">
              자료 업로드
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
