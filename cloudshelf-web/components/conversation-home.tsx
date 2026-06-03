import { Folder, MessageSquare, Plus } from "lucide-react";

import { type Conversation, type FolderItem } from "../lib/cloudshelf-ui";

type ConversationHomeProps = {
  onOpenConversation: (scope: Conversation["scope"]) => void;
  onSelectConversation: (conversationId: string) => void;
  selectedFolder: FolderItem;
  visibleConversations: Conversation[];
};

export function ConversationHome({
  onOpenConversation,
  onSelectConversation,
  selectedFolder,
  visibleConversations
}: ConversationHomeProps) {
  return (
    <div className="conversation-home" aria-label="대화 목록">
      <section className="conversation-panel">
        <div className="conversation-title">
          <div>
            <p>Conversations</p>
            <h2>대화 시작하기</h2>
          </div>
          <button className="new-chat-button" onClick={() => onOpenConversation("general")} type="button">
            <Plus size={16} aria-hidden="true" />
            새 대화
          </button>
        </div>

        <div className="start-options">
          <button onClick={() => onOpenConversation("general")} type="button">
            <MessageSquare size={18} aria-hidden="true" />
            <span>
              <strong>일반 대화 시작</strong>
              <small>특정 폴더에 묶지 않고 전체 자료와 자유롭게 대화</small>
            </span>
          </button>
          <button onClick={() => onOpenConversation("folder")} type="button">
            <Folder size={18} aria-hidden="true" />
            <span>
              <strong>{selectedFolder.name} 맥락으로 시작</strong>
              <small>왼쪽에서 선택한 자료 폴더를 우선 검색</small>
            </span>
          </button>
        </div>

        <div className="conversation-list">
          {visibleConversations.map((conversation) => (
            <button
              className="conversation-card"
              key={conversation.id}
              onClick={() => onSelectConversation(conversation.id)}
              type="button"
            >
              <span className="conversation-icon">
                {conversation.scope === "general" ? (
                  <MessageSquare size={17} aria-hidden="true" />
                ) : (
                  <Folder size={17} aria-hidden="true" />
                )}
              </span>
              <span className="conversation-copy">
                <strong>{conversation.title}</strong>
                <small>{conversation.preview}</small>
              </span>
              <span className="conversation-meta">
                <small>{conversation.updatedAt}</small>
                <em>{conversation.scope === "general" ? "일반" : conversation.folderName}</em>
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
