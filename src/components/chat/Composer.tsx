import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function Composer(props: { running: boolean; draft: string; placeholder: string; onSend: (text: string) => void; onStop: () => void }) {
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!props.draft) return;
    setText(props.draft);
    area.current?.focus();
  }, [props.draft]);

  const send = () => {
    const value = text.trim();
    if (!value || props.running) return;
    setText("");
    props.onSend(value);
  };
  return (
    <form className="composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea
        ref={area}
        name="message"
        aria-label="Message"
        rows={1}
        value={text}
        placeholder={props.placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // isComposing: Enter also confirms accents and CJK input.
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      {props.running ? (
        <button type="button" className="send" data-stop aria-label="Stop" onClick={props.onStop}><Square aria-hidden /></button>
      ) : (
        <button className="send" aria-label="Send" disabled={!text.trim()}><ArrowUp aria-hidden /></button>
      )}
    </form>
  );
}
