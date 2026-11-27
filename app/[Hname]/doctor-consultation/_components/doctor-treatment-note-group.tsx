"use client";

import { MultiSelectDropdown } from "./multi-select-dropdown";

export function DoctorTreatmentNoteGroup({
  doctors,
  value,
  onChange,
  readOnly = false,
}: {
  doctors: string[];
  value: string;
  onChange: (val: string) => void;
  readOnly?: boolean;
}) {
  let selected: { doctor: string; note: string }[] = [];
  try {
    const parsed = value ? JSON.parse(value) : [];
    if (Array.isArray(parsed)) {
      selected = parsed
        .map((item: unknown) => {
          if (typeof item === "string") {
            return { doctor: item, note: "" };
          } else if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            if (rec.doctor) {
              return { doctor: String(rec.doctor), note: String(rec.note || "") };
            }
          }
          return null;
        })
        .filter((item): item is { doctor: string; note: string } => item !== null);
    }
  } catch {
    selected = [];
  }

  const selectedDoctorNames = selected.map((s) => s.doctor);

  const handleDropdownChange = (newNamesJson: string) => {
    const newNames: string[] = JSON.parse(newNamesJson);
    const updated = newNames.map((name) => {
      const existing = selected.find((s) => s.doctor === name);
      return existing ? existing : { doctor: name, note: "" };
    });
    onChange(JSON.stringify(updated));
  };

  const updateDoctorNote = (doctor: string, note: string) => {
    const updated = selected.map((s) =>
      s.doctor === doctor ? { ...s, note } : s,
    );
    onChange(JSON.stringify(updated));
  };

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400">
          Choose Multiple Doctors
        </label>
        <MultiSelectDropdown
          options={doctors}
          value={JSON.stringify(selectedDoctorNames)}
          onChange={handleDropdownChange}
          placeholder="Select Doctors..."
          disabled={readOnly}
        />
      </div>

      {selected.length > 0 && (
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-400">
            Doctor Treatment Notes
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {selected.map((item) => (
              <div
                key={item.doctor}
                className="rounded-xl border border-gray-200 bg-gray-50/50 p-4 dark:border-gray-800 dark:bg-gray-900/30 flex flex-col gap-2"
              >
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                  {item.doctor}
                </span>
                <textarea
                  readOnly={readOnly}
                  value={item.note}
                  onChange={(e) => updateDoctorNote(item.doctor, e.target.value)}
                  rows={2}
                  className={`w-full rounded-lg border p-2.5 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                      ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                      : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                    }`}
                  placeholder={readOnly ? "No notes recorded" : `Write treatment instructions/note by ${item.doctor}...`}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
