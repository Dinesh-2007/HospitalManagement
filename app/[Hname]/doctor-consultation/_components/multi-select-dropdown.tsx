"use client";

import { useEffect, useRef, useState } from "react";

export function MultiSelectDropdown({
  options,
  value,
  onChange,
  placeholder = "Select...",
  disabled = false,
}: {
  options: string[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  let selected: string[] = [];
  try {
    if (value) {
      if (value.startsWith("[") && value.endsWith("]")) {
        selected = JSON.parse(value);
      } else {
        selected = [value];
      }
    } else {
      selected = [];
    }
  } catch {
    selected = [];
  }
  if (!Array.isArray(selected)) selected = [];

  const toggle = (opt: string) => {
    if (disabled) return;
    const newSelected = selected.includes(opt)
      ? selected.filter((o) => o !== opt)
      : [...selected, opt];
    onChange(JSON.stringify(newSelected));
  };

  const removeSelected = (e: React.MouseEvent, opt: string) => {
    e.stopPropagation();
    if (disabled) return;
    onChange(JSON.stringify(selected.filter((o) => o !== opt)));
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredOptions = options.filter((opt) =>
    opt.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <div className="relative" ref={dropdownRef}>
      <div
        onClick={() => { if (!disabled) setIsOpen(!isOpen); }}
        className={`min-h-10 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm flex flex-wrap items-center gap-1.5 justify-between ${disabled
            ? "bg-gray-50 text-gray-500 cursor-not-allowed dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
            : "bg-transparent cursor-pointer focus-within:border-brand-500 focus-within:ring-1 focus-within:ring-brand-500 dark:border-gray-700 dark:bg-gray-900"
          }`}
      >
        <div className="flex flex-wrap gap-1.5 items-center flex-1">
          {selected.length === 0 ? (
            <span className="text-gray-400 dark:text-gray-500">
              {placeholder}
            </span>
          ) : (
            selected.map((opt) => (
              <span
                key={opt}
                className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"
              >
                {opt}
                {!disabled && (
                  <button
                    type="button"
                    onClick={(e) => removeSelected(e, opt)}
                    className="hover:text-brand-950 dark:hover:text-brand-100 font-bold"
                  >
                    &times;
                  </button>
                )}
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-2 pl-2 text-gray-400 shrink-0">
          <svg
            className={`h-4 w-4 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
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
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-800 animate-in fade-in slide-in-from-top-1 duration-150">
          {options.length > 5 && (
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search..."
              className="mb-2 h-8 w-full rounded border border-gray-200 px-2 text-xs focus:border-brand-500 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white"
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <div className="space-y-1">
            {filteredOptions.length === 0 ? (
              <div className="p-2 text-xs text-gray-500 dark:text-gray-400">
                No options found.
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = selected.includes(opt);
                return (
                  <div
                    key={opt}
                    onClick={() => toggle(opt)}
                    className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm cursor-pointer transition select-none hover:bg-gray-50 dark:hover:bg-gray-700/50 ${isChecked ? "bg-brand-50/50 dark:bg-brand-950/20" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => { }}
                      className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:checked:bg-brand-500"
                    />
                    <span className="text-gray-700 dark:text-gray-300">
                      {opt}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
