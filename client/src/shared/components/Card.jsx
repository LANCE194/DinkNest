import { motion, useReducedMotion } from 'framer-motion';

export default function Card({ children, className = '', as: T = 'div', hoverLift = false, entranceDelay = 0, ...cardProps }) {
  const reduceMotion = useReducedMotion();
  const classes = `surface surface-card rounded-card shadow-card border line p-4 ${className}`;

  if (hoverLift && T === 'div') {
    return (
      <motion.div
        className={classes}
        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, delay: Math.min(entranceDelay, 0.15), ease: 'easeOut' }}
        {...cardProps}
      >
        {children}
      </motion.div>
    );
  }

  return <T className={classes} {...cardProps}>{children}</T>;
}
