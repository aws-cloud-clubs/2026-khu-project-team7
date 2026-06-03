import { ArrowLeft, Home as HomeIcon } from "lucide-react";

type ChatHeaderProps = {
  headerTitle: string;
  isThreadOpen: boolean;
  onScopeClick: () => void;
};

export function ChatHeader({ headerTitle, isThreadOpen, onScopeClick }: ChatHeaderProps) {
  return (
    <header className="chat-header">
      <button className="scope-button" onClick={onScopeClick} type="button">
        {isThreadOpen ? <ArrowLeft size={16} aria-hidden="true" /> : <HomeIcon size={16} aria-hidden="true" />}
        {headerTitle}
      </button>
    </header>
  );
}
