import { type ChangeEvent, type RefObject } from "react";
import { BookOpen, FileText, Folder, Library, MessageCircle, Plus, Upload } from "lucide-react";

import { type FolderItem, type ViewMode } from "../lib/cloudshelf-ui";
import { StatusIcon } from "./status-icon";

type SidebarProps = {
  activeView: ViewMode;
  folderItems: FolderItem[];
  onFileSelection: (event: ChangeEvent<HTMLInputElement>) => void;
  onSelectFolder: (folderName: string) => void;
  onSelectView: (view: ViewMode) => void;
  onUploadClick: () => void;
  selectedFolder: FolderItem;
  uploadInputRef: RefObject<HTMLInputElement>;
};

export function Sidebar({
  activeView,
  folderItems,
  onFileSelection,
  onSelectFolder,
  onSelectView,
  onUploadClick,
  selectedFolder,
  uploadInputRef
}: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="workspace-title">
        <div className="workspace-mark">C</div>
        <div>
          <h1>CloudShelf</h1>
          <p>study memory</p>
        </div>
      </div>

      <nav className="primary-nav" aria-label="CloudShelf navigation">
        <button className={activeView === "chat" ? "nav-item active" : "nav-item"} onClick={() => onSelectView("chat")} type="button">
          <MessageCircle size={16} aria-hidden="true" />
          대화
        </button>
        <button
          className={activeView === "library" ? "nav-item active" : "nav-item"}
          onClick={() => onSelectView("library")}
          type="button"
        >
          <Library size={16} aria-hidden="true" />
          자료함
        </button>
        <button className={activeView === "notes" ? "nav-item active" : "nav-item"} onClick={() => onSelectView("notes")} type="button">
          <BookOpen size={16} aria-hidden="true" />
          메모
        </button>
      </nav>

      <section className="sidebar-block" aria-labelledby="folders">
        <div className="block-heading">
          <span id="folders">자료 폴더</span>
          <button className="icon-button" title="폴더 추가" type="button">
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="folder-list">
          {folderItems.map((folder) => (
            <button
              className={folder.name === selectedFolder.name ? "folder active" : "folder"}
              key={folder.name}
              onClick={() => onSelectFolder(folder.name)}
              type="button"
            >
              <Folder size={15} aria-hidden="true" />
              <span>{folder.name}</span>
              <small>{folder.documents.length}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="sidebar-block folder-documents" aria-labelledby="folder-documents">
        <div className="block-heading">
          <span id="folder-documents">{selectedFolder.name} 자료</span>
        </div>

        <div className="document-list">
          {selectedFolder.documents.map((document) => (
            <button className="document-item" key={document.id} type="button">
              <FileText size={15} aria-hidden="true" />
              <span>
                <strong>{document.title}</strong>
                <small>{document.meta}</small>
              </span>
              <StatusIcon status={document.status} />
            </button>
          ))}
        </div>
      </section>

      <section className="upload-panel" aria-labelledby="upload-title">
        <input
          ref={uploadInputRef}
          accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          className="file-input"
          multiple
          onChange={onFileSelection}
          type="file"
        />
        <div>
          <span id="upload-title">{selectedFolder.name}</span>
          <strong>이 폴더에 자료 추가</strong>
        </div>
        <button className="upload-drop" onClick={onUploadClick} type="button">
          <Upload size={16} aria-hidden="true" />
          <span>PDF, TXT, MD 업로드</span>
        </button>
      </section>
    </aside>
  );
}
