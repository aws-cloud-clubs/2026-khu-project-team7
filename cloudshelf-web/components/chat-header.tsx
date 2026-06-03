import { ArrowLeft, Folder, Globe2, Home as HomeIcon } from "lucide-react";

type ChatHeaderProps = {
  headerTitle: string;
  isThreadOpen: boolean;
  onScopeClick: () => void;
  threadScope: string;
};

export function ChatHeader({ headerTitle, isThreadOpen, onScopeClick, threadScope }: ChatHeaderProps) {
  return (
    <header className="chat-header">
      <button className="scope-button" onClick={onScopeClick} type="button">
        {isThreadOpen ? <ArrowLeft size={16} aria-hidden="true" /> : <HomeIcon size={16} aria-hidden="true" />}
        {headerTitle}
      </button>

      <div className="header-actions">
        <button className="scope-pill active" type="button">
          <Folder size={14} aria-hidden="true" />
          {threadScope === "일반 대화" ? "일반" : threadScope}
        </button>
        <button className="scope-pill" type="button">
          <Globe2 size={14} aria-hidden="true" />
          전체 자료
        </button>
      </div>
    </header>
  );
}
