"use client";

interface CarePlanRow {
  time: string;
  ampm: string;
  description: string;
  frequency: string;
  startDate: string;
}

export function CarePlanTable({
  value,
  onChange,
  todayDate,
  readOnly = false,
}: {
  value: string;
  onChange: (val: string) => void;
  todayDate: string;
  readOnly?: boolean;
}) {
  let rows: CarePlanRow[] = [];
  try {
    const parsed = value ? JSON.parse(value) : [];
    if (Array.isArray(parsed)) {
      rows = parsed
        .map((item: unknown): CarePlanRow | null => {
          if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            return {
              time: String(rec.time || "08:00"),
              ampm: String(rec.ampm || "AM"),
              description: String(rec.description || ""),
              frequency: String(rec.frequency || "Daily"),
              startDate: String(
                rec.startDate ||
                todayDate ||
                new Date().toISOString().split("T")[0],
              ),
            };
          }
          return null;
        })
        .filter((item): item is CarePlanRow => item !== null);
    }
  } catch {
    rows = [];
  }

  const handleAddRow = () => {
    const newRows = [
      ...rows,
      {
        time: "08:00",
        ampm: "AM",
        description: "",
        frequency: "Daily",
        startDate: todayDate || new Date().toISOString().split("T")[0],
      },
    ];
    onChange(JSON.stringify(newRows));
  };

  const handleRemoveRow = (index: number) => {
    const newRows = rows.filter((_, idx) => idx !== index);
    onChange(JSON.stringify(newRows));
  };

  const handleUpdateRow = (
    index: number,
    field: keyof CarePlanRow,
    val: string,
  ) => {
    const newRows = rows.map((row, idx) =>
      idx === index ? { ...row, [field]: val } : row,
    );
    onChange(JSON.stringify(newRows));
  };

  return (
    <div className="space-y-4 mt-2">
      <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
        <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead className="bg-gray-50 dark:bg-gray-800/50">
            <tr>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 w-16">
                #
              </th>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 w-44">
                Time
              </th>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300">
                Description
              </th>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 w-48">
                Frequency
              </th>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 dark:text-gray-300 w-40">
                Start Date
              </th>
              {!readOnly && (
                <th className="px-4 py-3 text-center font-semibold text-gray-700 dark:text-gray-300 w-24">
                  Action
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-transparent">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={readOnly ? 5 : 6}
                  className="px-4 py-8 text-center text-gray-500 dark:text-gray-400"
                >
                  No care plan items added yet.
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={index}
                  className="hover:bg-gray-50/50 dark:hover:bg-gray-900/30"
                >
                  <td className="px-4 py-3 text-gray-500 dark:text-gray-400 font-medium">
                    {index + 1}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        disabled={readOnly}
                        value={row.time}
                        onChange={(e) =>
                          handleUpdateRow(index, "time", e.target.value)
                        }
                        placeholder="e.g. 08:00"
                        className={`h-9 w-20 rounded-lg border px-2 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                            ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                            : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                          }`}
                      />
                      <select
                        disabled={readOnly}
                        value={row.ampm}
                        onChange={(e) =>
                          handleUpdateRow(index, "ampm", e.target.value)
                        }
                        className={`h-9 rounded-lg border px-2 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                            ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                            : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                          }`}
                      >
                        <option value="AM">AM</option>
                        <option value="PM">PM</option>
                      </select>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <textarea
                      readOnly={readOnly}
                      value={row.description}
                      onChange={(e) =>
                        handleUpdateRow(index, "description", e.target.value)
                      }
                      placeholder={readOnly ? "No care instructions recorded" : "Enter care instructions (e.g. Administer pain medication, monitor vitals)..."}
                      rows={2}
                      className={`w-full rounded-lg border p-2 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                          ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                          : "border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                        }`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <select
                      disabled={readOnly}
                      value={row.frequency}
                      onChange={(e) =>
                        handleUpdateRow(index, "frequency", e.target.value)
                      }
                      className={`h-9 w-full rounded-lg border px-3 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                          ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                          : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                        }`}
                    >
                      <option value="Daily">Daily</option>
                      <option value="Twice Daily">Twice Daily (BID)</option>
                      <option value="Thrice Daily">Thrice Daily (TID)</option>
                      <option value="Every 4 Hours">Every 4 Hours</option>
                      <option value="Every 6 Hours">Every 6 Hours</option>
                      <option value="Every 8 Hours">Every 8 Hours</option>
                      <option value="Every 12 Hours">Every 12 Hours</option>
                      <option value="As Needed (PRN)">As Needed (PRN)</option>
                      <option value="Once Weekly">Once Weekly</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="date"
                      disabled={readOnly}
                      value={row.startDate}
                      onChange={(e) =>
                        handleUpdateRow(index, "startDate", e.target.value)
                      }
                      className={`h-9 w-full rounded-lg border px-2 text-xs focus:border-brand-500 focus:ring-1 focus:ring-brand-500 ${readOnly
                          ? "bg-gray-50 text-gray-500 cursor-not-allowed border-gray-200 dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                          : "border-gray-300 bg-transparent dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                        }`}
                    />
                  </td>
                        {!readOnly && (
                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(index)}
                              className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500 dark:text-gray-500 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition"
                              title="Remove Row"
                            >
                  <svg
                    className="h-4.5 w-4.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                    />
                  </svg>
                </button>
                    </td>
                  )}
        </tr>
        ))
            )}
      </tbody>
    </table>
      </div >
      {!readOnly && (
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50/50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:border-brand-900/40 dark:bg-brand-950/20 dark:text-brand-300 dark:hover:bg-brand-950/40 transition"
        >
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4v16m8-8H4"
            />
          </svg>
          Add Care Plan Row
        </button >
      )
}
    </div >
  );
}
