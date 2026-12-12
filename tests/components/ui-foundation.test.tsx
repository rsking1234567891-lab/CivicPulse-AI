import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  StatCard,
} from "@/components/ui";

describe("UI foundation components", () => {
  it("renders Button with accessible loading state", () => {
    render(<Button isLoading>Submitting</Button>);
    const button = screen.getByRole("button", { name: "Submitting" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("renders FormField with label and validation error", () => {
    render(
      <FormField id="pin" label="PIN Code" required error="Invalid PIN code">
        <Input id="pin" hasError />
      </FormField>
    );

    expect(screen.getByLabelText(/PIN Code/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Invalid PIN code");
  });

  it("renders StatCard, LoadingState, and ErrorState retry action", () => {
    const onRetry = vi.fn();
    render(
      <div>
        <StatCard title="Jurisdiction" value="All India" subtitle="28 States & 8 UTs" />
        <LoadingState title="Loading data" />
        <ErrorState title="Load failed" onRetry={onRetry} />
      </div>
    );

    expect(screen.getByText("All India")).toBeInTheDocument();
    expect(screen.getByText("Loading data")).toBeInTheDocument();

    const retryBtn = screen.getByRole("button", { name: "Try again" });
    retryBtn.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
