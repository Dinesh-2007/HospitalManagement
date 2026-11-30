"use client";

import { useHospitalCurrency } from "@/components/context/HospitalCurrencyContext";
import type { ItemMasterMedicine } from "../utils";

type MedicinePickerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  medicineSearchQuery: string;
  onSearchChange: (value: string) => void;
  itemMasterError: string | null;
  isLoadingItemMaster: boolean;
  currentModalMedicines: ItemMasterMedicine[];
  filteredCount: number;
  modalCurrentPage: number;
  modalItemsPerPage: number;
  modalTotalPages: number;
  onPageChange: (nextPage: number) => void;
  selectedMedicineIds: Set<string>;
  onToggleMedicineSelection: (id: string) => void;
  onToggleAllSelections: () => void;
  onAddSelected: () => void;
};

export function MedicinePickerModal({
  isOpen,
  onClose,
  medicineSearchQuery,
  onSearchChange,
  itemMasterError,
  isLoadingItemMaster,
  currentModalMedicines,
  filteredCount,
  modalCurrentPage,
  modalItemsPerPage,
  modalTotalPages,
  onPageChange,
  selectedMedicineIds,
  onToggleMedicineSelection,
  onToggleAllSelections,
  onAddSelected,
}: MedicinePickerModalProps) {
  const { formatCurrency } = useHospitalCurrency();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col rounded-xl bg-white shadow-2xl dark:bg-gray-900">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-gray-200 p-5 dark:border-gray-800">
          <h3 className="text-lg font-medium text-gray-900 dark:text-white">
            Select Medicines (Live Stock &amp; Active Price)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-300"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex flex-1 flex-col overflow-hidden p-5">
          <div className="mb-4 flex items-center gap-4">
            <div className="relative flex-1">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3">
                <svg
                  className="h-4 w-4 text-gray-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
              </span>
              <input
                type="text"
                placeholder="Search by code, brand, generic salt, or manufacturer"
                value={medicineSearchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                className="h-10 w-full rounded-lg border border-gray-300 bg-transparent pl-10 pr-4 text-sm focus:border-brand-500 focus:outline-hidden focus:ring-1 focus:ring-brand-500 dark:border-gray-700 dark:text-white"
              />
            </div>
          </div>

          {itemMasterError ? (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
              {itemMasterError}
            </div>
          ) : null}

          <div className="flex-1 overflow-auto rounded-lg border border-gray-200 dark:border-gray-800">
            <table className="min-w-full divide-y divide-gray-200 text-xs dark:divide-gray-800">
              <thead className="sticky top-0 bg-gray-50 dark:bg-gray-800/80 backdrop-blur-md font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-2.5 py-2 text-left">
                    <input
                      type="checkbox"
                      className="rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                      checked={
                        selectedMedicineIds.size ===
                          currentModalMedicines.length &&
                        currentModalMedicines.length > 0
                      }
                      onChange={onToggleAllSelections}
                    />
                  </th>
                  <th className="px-2.5 py-2 text-left">Code</th>
                  <th className="px-2.5 py-2 text-left">Medicine Name</th>
                  <th className="px-2.5 py-2 text-left">Generic / Salt</th>
                  <th className="px-2.5 py-2 text-left">Manufacturer</th>
                  <th className="px-2.5 py-2 text-left">Strength</th>
                  <th className="px-2.5 py-2 text-left">UOM</th>
                  <th className="px-2.5 py-2 text-right">Stock</th>
                  <th className="px-2.5 py-2 text-right">Selling Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-800 dark:bg-transparent">
                {isLoadingItemMaster ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-gray-500">
                      Loading medicines from Item Master...
                    </td>
                  </tr>
                ) : currentModalMedicines.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-gray-500">
                      No medicines found in Item Master.
                    </td>
                  </tr>
                ) : (
                  currentModalMedicines.map((medicine) => (
                    <tr
                      key={medicine.id}
                      onClick={() => onToggleMedicineSelection(medicine.id)}
                      className="cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50"
                    >
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          className="rounded border-gray-300 text-brand-500 focus:ring-brand-500"
                          checked={selectedMedicineIds.has(medicine.id)}
                          onChange={() => onToggleMedicineSelection(medicine.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-900 dark:text-gray-300">
                        {medicine.code}
                      </td>
                      <td className="px-2.5 py-1.5 font-medium text-gray-900 dark:text-gray-300">
                        {medicine.name}
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-300">
                        {medicine.genericName || "—"}
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-400">
                        {medicine.manufacturer || "—"}
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-400">
                        {medicine.strength || "—"}
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-600 dark:text-gray-400">
                        {medicine.uom || "—"}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-semibold ${
                          medicine.stock <= 0
                            ? "text-red-500"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {medicine.stock}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-medium text-gray-900 dark:text-gray-200">
                        {medicine.price > 0 ? formatCurrency(medicine.price) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-4 dark:border-gray-800">
            <span className="text-sm text-gray-500 dark:text-gray-400">
              Showing{" "}
              {Math.min(
                (modalCurrentPage - 1) * modalItemsPerPage + 1,
                filteredCount,
              )}{" "}
              to {Math.min(modalCurrentPage * modalItemsPerPage, filteredCount)} of{" "}
              {filteredCount} items
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onPageChange(Math.max(1, modalCurrentPage - 1))}
                disabled={modalCurrentPage === 1}
                className="rounded border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300"
              >
                Prev
              </button>

              {Array.from({ length: Math.min(3, modalTotalPages) }).map(
                (_, idx) => {
                  let pageNum = modalCurrentPage;
                  if (modalCurrentPage === 1) pageNum = idx + 1;
                  else if (
                    modalCurrentPage === modalTotalPages &&
                    modalTotalPages > 2
                  )
                    pageNum = modalTotalPages - 2 + idx;
                  else pageNum = modalCurrentPage - 1 + idx;

                  if (pageNum > modalTotalPages || pageNum < 1) return null;

                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => onPageChange(pageNum)}
                      className={`min-w-[32px] rounded border px-2 py-1.5 text-sm font-medium ${
                        modalCurrentPage === pageNum
                          ? "border-brand-500 bg-brand-500 text-white"
                          : "border-transparent text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                },
              )}

              <button
                type="button"
                onClick={() =>
                  onPageChange(Math.min(modalTotalPages, modalCurrentPage + 1))
                }
                disabled={
                  modalCurrentPage === modalTotalPages || modalTotalPages === 0
                }
                className="rounded border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300"
              >
                Next
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-gray-200 p-5 dark:border-gray-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onAddSelected}
            disabled={selectedMedicineIds.size === 0}
            className="rounded-lg bg-brand-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            Add Selected ({selectedMedicineIds.size})
          </button>
        </div>
      </div>
    </div>
  );
}
