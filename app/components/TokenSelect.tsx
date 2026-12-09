"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

interface TokenOption {
  symbol: string;
  name: string;
}

export function TokenSelect({
  tokens,
  value,
  onChange,
}: {
  tokens: TokenOption[];
  value: string;
  onChange: (symbol: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() =>
    Math.max(0, tokens.findIndex((token) => token.symbol === value)),
  );
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (symbol: string) => `${id}-${symbol}`;
  const selected = tokens.find((token) => token.symbol === value);

  useEffect(() => {
    setActive(Math.max(0, tokens.findIndex((token) => token.symbol === value)));
  }, [value]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (index: number) => {
    const token = tokens[index];
    if (token === undefined) {
      return;
    }
    onChange(token.symbol);
    setOpen(false);
    button.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        setActive(Math.max(0, tokens.findIndex((token) => token.symbol === value)));
        setOpen(true);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(tokens.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(tokens.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="token-select" ref={root}>
      <button
        ref={button}
        type="button"
        className="token-select-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Token, ${selected?.symbol ?? value}`}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onKeyDown}
      >
        <span>{selected?.symbol ?? value}</span>
        <span className="token-select-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div
          className="token-select-menu"
          role="listbox"
          id={listId}
          aria-label="Token"
          aria-activedescendant={optionId(tokens[active]?.symbol ?? value)}
          tabIndex={-1}
        >
          {tokens.map((token, index) => (
            <div
              key={token.symbol}
              id={optionId(token.symbol)}
              role="option"
              aria-selected={token.symbol === value}
              className={[
                "token-option",
                index === active ? "is-active" : "",
                token.symbol === value ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <span>{token.symbol}</span>
              {token.symbol === value && (
                <span className="token-option-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}