"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PaginationMeta } from "@/features/administration/module6-types";
import { formatIndianNumber } from "@/utils";
import { Button } from "./button";

export interface PaginationBarProps {
  pagination: PaginationMeta | null;
  onPageChange: (nextPage: number) => void;
  isLoading?: boolean;
  itemLabel?: string;
}

export function PaginationBar({
  pagination,
  onPageChange,
  isLoading = false,
  itemLabel = "records",
}: PaginationBarProps) {
  if (!pagination) {
    return null;
  }

  const totalPages = Math.max(1, pagination.totalPages);

  return (
    <div className="flex flex-col gap-3 border-t border-grey-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-grey-600">
        Showing page{" "}
        <span className="font-semibold text-navy-900">{pagination.page}</span> of{" "}
        <span className="font-semibold text-navy-900">{totalPages}</span> (
        <span className="font-semibold text-navy-900">
          {formatIndianNumber(pagination.totalItems)}
        </span>{" "}
        {itemLabel})
      </p>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoading || !pagination.hasPreviousPage}
          onClick={() => onPageChange(pagination.page - 1)}
          leftIcon={<ChevronLeft className="h-4 w-4" />}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoading || !pagination.hasNextPage}
          onClick={() => onPageChange(pagination.page + 1)}
          rightIcon={<ChevronRight className="h-4 w-4" />}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
