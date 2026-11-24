"use client";

import type { HierarchyData } from "../types";

export function HierarchyTab({
  hname,
  hierarchy,
  isLoadingHierarchy,
  onRefresh,
  onDeleteBuilding,
}: {
  hname: string;
  hierarchy: HierarchyData | null;
  isLoadingHierarchy: boolean;
  onRefresh: () => void;
  onDeleteBuilding: (url: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03] space-y-4">
      <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
        <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
          Live Hospital Hierarchy Tree
        </h3>
        <button
          type="button"
          onClick={onRefresh}
          className="text-xs text-brand-600 hover:underline"
        >
          Refresh
        </button>
      </div>

      {isLoadingHierarchy ? (
        <p className="text-sm text-gray-500">
          Loading current hospital hierarchy...
        </p>
      ) : !hierarchy || (hierarchy.buildings ?? []).length === 0 ? (
        <p className="text-sm text-gray-500">
          No hospital infrastructure generated yet. Use the Interactive Setup
          Wizard to generate your buildings.
        </p>
      ) : (
        <div className="space-y-4">
          {(hierarchy.buildings as Array<Record<string, unknown>>).map((b) => {
            const bFloors = (
              (hierarchy.floors ?? []) as Array<Record<string, unknown>>
            ).filter((f) => Number(f.building_id) === Number(b.id));
            return (
              <div
                key={String(b.id)}
                className="rounded-xl border border-gray-200 p-4 space-y-3 dark:border-gray-800"
              >
                <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-brand-600 dark:text-brand-400 uppercase">
                      BLD
                    </span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {String(b.building_name)}
                    </span>
                    {Boolean(b.code) && (
                      <span className="text-xs font-mono text-gray-500">
                        ({String(b.code)})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onDeleteBuilding(
                        `/${hname}/bed-management/infrastructure/delete-building?id=${encodeURIComponent(
                          String(b.id),
                        )}&name=${encodeURIComponent(String(b.building_name))}&code=${encodeURIComponent(
                          String(b.code || ""),
                        )}&isDb=true`,
                      )
                    }
                    className="text-xs text-red-600 font-medium hover:underline"
                  >
                    Delete Building
                  </button>
                </div>

                <div className="pl-4 space-y-2 border-l-2 border-gray-200 dark:border-gray-700">
                  {bFloors.map((f) => {
                    const fDepts = (
                      (hierarchy.floorDepartments ?? []) as Array<
                        Record<string, unknown>
                      >
                    ).filter((fd) => Number(fd.floor_id) === Number(f.id));
                    return (
                      <div key={String(f.id)} className="space-y-1">
                        <div className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                          {String(f.floor_name)}
                        </div>
                        <div className="pl-4 text-xs text-gray-600 dark:text-gray-400">
                          Departments:{" "}
                          {fDepts.length > 0
                            ? fDepts
                                .map((d) => String(d.department_name))
                                .join(", ")
                            : "None"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
