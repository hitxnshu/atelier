import type { ButtonHTMLAttributes } from 'react';

const base =
  'inline-flex items-center justify-center gap-2 rounded-control text-sm font-medium transition duration-200 hover:-translate-y-px active:translate-y-0 active:scale-[.98] disabled:pointer-events-none disabled:opacity-50';
const variants = {
  primary: 'bg-accent text-on-accent shadow-soft hover:brightness-105',
  secondary: 'border border-line bg-surface hover:border-line-strong',
  ghost: 'text-muted hover:bg-line hover:text-ink',
  danger: 'border border-line bg-surface text-danger hover:border-danger',
};
const sizes = { sm: 'min-h-9 px-3', md: 'min-h-11 px-5', icon: 'size-10' };

export type ButtonVariant = keyof typeof variants;
/** Class names on their own, so links can look like buttons. */
export const buttonClass = (variant: ButtonVariant = 'primary', size: keyof typeof sizes = 'md') =>
  `${base} ${variants[variant]} ${sizes[size]}`;

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: keyof typeof sizes;
}
export function Button({ variant, size, className = '', type = 'button', ...rest }: Props) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}
