import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { createId } from "../../lib/utils";

import { applyStepPatch } from "../../lib/step-editing";

const StepsContext = createContext(null);

export function StepsProvider({ children }) {
  const [steps, setSteps] = useState([]);

  const addStep = useCallback((step) => {
    setSteps((current) => [
      ...current,
      { id: step.id || createId(), status: step.status || "pending", ...step },
    ]);
  }, []);

  const removeStep = useCallback((id) => {
    setSteps((current) => current.filter((step) => step.id !== id));
  }, []);

  const updateStep = useCallback((id, patch) => {
    setSteps((current) => current.map((step) => (step.id === id ? applyStepPatch(step, patch) : step)));
  }, []);

  const moveStep = useCallback((from, to) => {
    setSteps((current) => {
      if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const replaceSteps = useCallback((next) => {
    setSteps((next || []).map((step) => ({ id: step.id || createId(), status: "pending", ...step })));
  }, []);

  const value = useMemo(
    () => ({ steps, setSteps, addStep, removeStep, updateStep, moveStep, replaceSteps, clearSteps: () => setSteps([]) }),
    [steps, addStep, removeStep, updateStep, moveStep, replaceSteps],
  );

  return <StepsContext.Provider value={value}>{children}</StepsContext.Provider>;
}

export function useSteps() {
  const context = useContext(StepsContext);
  if (!context) throw new Error("useSteps, StepsProvider içinde kullanılmalıdır.");
  return context;
}

export default StepsContext;

