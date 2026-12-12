import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/utils";

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  options?: SelectOption[];
  placeholder?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    { className, hasError = false, options, placeholder, children, ...props },
    ref
  ) => {
    return (
      <div className="relative">
        <select
          ref={ref}
          aria-invalid={hasError || undefined}
          className={cn(
            "flex h-10 w-full appearance-none rounded-lg border bg-white pl-3.5 pr-9 py-2 text-sm text-navy-900",
            "transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1",
            "disabled:cursor-not-allowed disabled:bg-grey-100 disabled:text-grey-500",
            hasError
              ? "border-red-600 focus:border-red-600 focus:ring-red-200"
              : "border-grey-300 focus:border-cyan-600 focus:ring-cyan-500/25",
            className
          )}
          {...props}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options
            ? options.map((option) => (
                <option
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                >
                  {option.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-500"
        />
      </div>
    );
  }
);

Select.displayName = "Select";
