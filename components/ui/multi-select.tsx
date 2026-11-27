"use client";

import { useEffect, useRef, useState } from "react";

type MultiSelectProps = {
  id?: string;
  options: string[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  className?: string;
};

/**
 * Dropdown multi-select input with removable tag pills and checkbox options.
 */
export function MultiSelect({
  id,
  options,
  value,
  onChange,
  placeholder = "Select...",
  className = "",
}: MultiSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const toggleOption = (option: string) => {
    const next = value.includes(option)
      ? value.filter((item) => item !== option)
      : [...value, option];
    onChange(next);
  };

  const removeSelected = (e: React.MouseEvent, option: string) => {
    e.stopPropagation();
    onChange(value.filter((item) => item !== option));
  };

  const filteredOptions = options.filter((opt) =>
    opt.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div
        id={id}
        role="combobox"
        aria-expanded={isOpen}
        aria-controls={id ? `${id}-listbox` : undefined}
        tabIndex={0}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setIsOpen((prev) => !prev);
          } else if (e.key === "Escape") {
            setIsOpen(false);
          }
        }}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-gray-300 bg-transparent px-3 py-2 text-sm text-gray-800 shadow-theme-xs focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:focus:border-brand-800"
      >
        <div className="flex flex-1 flex-wrap items-center gap-1.5 min-w-0">
          {value.length === 0 ? (
            <span className="text-gray-400 dark:text-white/30">
              {placeholder}
            </span>
          ) : (
            value.map((opt) => (
              <span
                key={opt}
                className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"
              >
                <span>{opt}</span>
                <button
                  type="button"
                  aria-label={`Remove ${opt}`}
                  onClick={(e) => removeSelected(e, opt)}
                  className="ml-0.5 font-bold hover:text-brand-950 dark:hover:text-brand-100"
                >
                  &times;
                </button>
              </span>
            ))
          )}
        </div>
        <svg
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </div>

      {isOpen && (
        <div
          id={id ? `${id}-listbox` : undefined}
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 top-full z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-800"
        >
          {options.length > 5 && (
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Search..."
              className="mb-2 h-8 w-full rounded border border-gray-200 px-2 text-xs focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
            />
          )}
          <div className="space-y-1">
            {filteredOptions.length === 0 ? (
              <div className="p-2 text-xs text-gray-500 dark:text-gray-400">
                No options found.
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = value.includes(opt);
                return (
                  <label
                    key={opt}
                    onClick={(e) => e.stopPropagation()}
                    className={`flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 text-sm transition hover:bg-gray-50 dark:hover:bg-gray-700/50 ${
                      isChecked ? "bg-brand-50/50 dark:bg-brand-950/20" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOption(opt)}
                      className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800"
                    />
                    <span className="text-gray-700 dark:text-gray-300">
                      {opt}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
