import { type FormEvent, type KeyboardEvent, useEffect, useRef } from "react";
import { FilePlus2, FileText, Paperclip, Search, Send, Sparkles } from "lucide-react";

import { type ChatMessage } from "../lib/cloudshelf-ui";
import { type QuestionSource } from "../lib/cloudshelf-api";

type ChatThreadProps = {
  composerValue: string;
  onComposerChange: (value: string) => void;
  onQuestionSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUploadClick: () => void;
  threadMessages: ChatMessage[];
  threadScope: string;
  threadTitle: string;
};

export function ChatThread({
  composerValue,
  onComposerChange,
  onQuestionSubmit,
  onUploadClick,
  threadMessages,
  threadScope,
  threadTitle
}: ChatThreadProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
      return;
    }

    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  useEffect(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement) {
      return;
    }
    scrollElement.scrollTo({
      behavior: "smooth",
      top: scrollElement.scrollHeight
    });
  }, [threadMessages]);

  return (
    <>
      <div className="chat-scroll" aria-label="CloudShelf chat" ref={scrollRef}>
        <section className="empty-state compact">
          <div className="sparkle-mark">
            <Sparkles size={20} aria-hidden="true" />
          </div>
          <h2>{threadTitle}</h2>
          <p>
            {threadScope === "일반 대화"
              ? "자료 폴더를 고정하지 않고 전체 맥락에서 자유롭게 대화합니다."
              : `${threadScope} 자료를 먼저 찾아보고 답합니다.`}
          </p>
        </section>

        {threadMessages.map((message) => (
          <article className={message.role === "user" ? "message user-message" : "message assistant-message"} key={message.id}>
            <div className={message.role === "user" ? "avatar user-avatar" : "avatar assistant-avatar"}>
              {message.role === "user" ? "나" : "C"}
            </div>
            <div className="message-body">
              {message.status === "thinking" && (
                <div className="thinking-status">
                  <span />
                  {message.progress}
                </div>
              )}
              {message.body && <p className={message.status === "failed" ? "error-message" : undefined}>{message.body}</p>}
              <SourceDisclosure sources={message.sources ?? []} />
            </div>
          </article>
        ))}
      </div>

      <footer className="composer-wrap">
        <div className="composer-meta">
          <button type="button">
            <Search size={14} aria-hidden="true" />
            {threadScope === "일반 대화" ? "전체 자료에서 검색" : `${threadScope}에서 검색`}
          </button>
          <button onClick={onUploadClick} type="button">
            <FilePlus2 size={14} aria-hidden="true" />
            자료 첨부
          </button>
        </div>

        <form className="composer" onSubmit={onQuestionSubmit}>
          <button className="composer-icon" onClick={onUploadClick} type="button" title="파일 첨부">
            <Paperclip size={18} aria-hidden="true" />
          </button>
          <textarea
            aria-label="질문 입력"
            onChange={(event) => onComposerChange(event.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder="이번 발표에서 CloudWatch랑 SQS를 왜 썼는지 짧게 설명해줘"
            value={composerValue}
          />
          <button className="send-button" disabled={!composerValue.trim()} type="submit" title="보내기">
            <Send size={17} aria-hidden="true" />
          </button>
        </form>
      </footer>
    </>
  );
}

function SourceDisclosure({ sources }: { sources: QuestionSource[] }) {
  if (!sources.length) {
    return null;
  }

  const primary = sources[0];
  return (
    <details className="source-disclosure">
      <summary>
        <FileText size={14} aria-hidden="true" />
        <span>{primary.title}</span>
        <small>관련 출처 {sources.length}개</small>
      </summary>
      <div className="source-detail-list" aria-label="답변 출처">
        {sources.map((source, index) => (
          <article key={`${source.documentId}-${source.chunkId}-${index}`}>
            <strong>{source.title}</strong>
            <small>{source.chunkId}</small>
            {source.text && <p>{source.text}</p>}
          </article>
        ))}
      </div>
    </details>
  );
}
