import { motion, useReducedMotion } from 'framer-motion';
import Button from './Button';

export default function AuthActionButton({ className = '', full = true, loading = false, ...props }) {
  const reduceMotion = useReducedMotion();
  const pulse = reduceMotion ? { scale: 1 } : { scale: loading ? [1, 1.22, 1] : [1, 1.1, 1] };

  return (
    <motion.div className="auth-action-dock" data-loading={loading ? 'true' : undefined}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={!reduceMotion ? { y: -1 } : undefined}
      transition={{ duration: 0.36, ease: 'easeOut' }}>
      <motion.span className="auth-action-socket" aria-hidden="true" animate={pulse}
        transition={{ duration: loading ? 0.7 : 2.2, ease: 'easeInOut', repeat: reduceMotion ? 0 : Infinity }} />
      <svg className="auth-action-tether" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <motion.path d="M50 0 L50 20" fill="none"
          initial={reduceMotion ? false : { pathLength: 0 }}
          animate={{ pathLength: reduceMotion ? 1 : loading ? [0.45, 1] : [0.78, 1], stroke: loading ? '#1A6B5E' : '#9DB3AA', strokeWidth: loading ? 2 : 1.5 }}
          transition={{ pathLength: { duration: loading ? 0.42 : 1.3, ease: 'easeInOut', repeat: reduceMotion ? 0 : Infinity, repeatType: 'reverse', delay: reduceMotion ? 0 : 0.18 }, stroke: { duration: 0.2 }, strokeWidth: { duration: 0.2 } }} />
        <motion.circle cx="50" cy="20" r="4"
          initial={reduceMotion ? false : { scale: 0 }}
          animate={pulse}
          transition={{ duration: loading ? 0.7 : 2.2, ease: 'easeInOut', repeat: reduceMotion ? 0 : Infinity }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
      </svg>
      <Button full={full} loading={loading} className={`auth-action-button ${className}`} {...props} />
    </motion.div>
  );
}
