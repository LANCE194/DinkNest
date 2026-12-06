import { forwardRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
const V = {
  primary: 'bg-court text-white hover:brightness-95',
  book: 'bg-volt text-navy hover:brightness-95 font-semibold',
  secondary: 'border line text-court bg-white hover:bg-court/5',
  danger: 'bg-alert text-alert-ink hover:brightness-105',
  ghost: 'bg-transparent hover:bg-black/5',
};
/** The only button. Minimum height 44 px. Never write a one-off <button> inside a feature folder. */
const Button = forwardRef(function Button({ variant = 'primary', loading = false, disabled, children, className = '', icon: I, type = 'button', full, ...p }, ref) {
  const reduceMotion = useReducedMotion();
  const unavailable = disabled || loading;
  return (
    <motion.button ref={ref} type={type} disabled={unavailable} aria-busy={loading || undefined}
      className={`button-polish inline-flex items-center justify-center gap-2 min-h-tap min-w-tap px-4 rounded-card font-medium transition-colors duration-fast disabled:opacity-60 disabled:cursor-not-allowed ${full ? 'w-full' : ''} ${V[variant]} ${className}`}
      whileTap={!reduceMotion && !unavailable ? { scale: 0.98 } : undefined}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      {...p}>
      {loading ? <motion.span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent" aria-hidden="true"
        animate={reduceMotion ? { rotate: 0 } : { rotate: 360 }}
        transition={{ duration: 0.75, ease: 'linear', repeat: Infinity }} /> : I ? <I size={18} aria-hidden="true" /> : null}
      <span>{children}</span>
    </motion.button>
  );
});
export default Button;
