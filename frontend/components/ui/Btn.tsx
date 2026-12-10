import type { ButtonHTMLAttributes } from "react";

const variants = {
  primary: "bg-burgundy text-white hover:bg-wine",
  outline: "border border-burgundy text-burgundy hover:bg-burgundy hover:text-white",
  danger: "border border-burgundy bg-white text-burgundy hover:bg-burgundy hover:text-white",
  ghost: "text-burgundy hover:bg-ivory",
} as const;

export function Btn({
  variant = "primary", small = false, className = "", type = "button", ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; small?: boolean }) {
  return (
    <button
      type={type}
      className={`rounded-lg font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        small ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"
      } ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
