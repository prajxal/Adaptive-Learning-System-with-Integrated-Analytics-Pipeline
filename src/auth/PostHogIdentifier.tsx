import { useUser } from "@clerk/clerk-react";
import { usePostHog } from "@posthog/react";
import { useEffect, useRef } from "react";
import {
  getSignupMethod,
  getSignupTrackedStorageKey,
  isRecentSignup,
} from "../lib/landingExperiment";

export default function PostHogIdentifier() {
  const { user, isLoaded, isSignedIn } = useUser();
  const posthog = usePostHog();
  const prevIsSignedInRef = useRef<boolean>(false);
  const trackedSignupsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isLoaded) return;

    if (isSignedIn && user) {
      posthog.identify(user.id, {
        email: user.primaryEmailAddress?.emailAddress,
        name: user.fullName,
        username: user.username,
      });
      prevIsSignedInRef.current = true;

      if (isRecentSignup(user.createdAt) && !trackedSignupsRef.current.has(user.id)) {
        const storageKey = getSignupTrackedStorageKey(user.id);
        let alreadyTracked = false;
        try {
          alreadyTracked = localStorage.getItem(storageKey) === "1";
        } catch {
          // Ignore storage read errors in restricted environments
        }

        if (!alreadyTracked) {
          trackedSignupsRef.current.add(user.id);
          try {
            localStorage.setItem(storageKey, "1");
          } catch {
            // Ignore storage write errors
          }
          const method = getSignupMethod(user);
          posthog.capture("signup_completed", method ? { method } : undefined);
        } else {
          trackedSignupsRef.current.add(user.id);
        }
      }
    } else if (!isSignedIn && prevIsSignedInRef.current) {
      posthog.reset();
      prevIsSignedInRef.current = false;
    }
  }, [isLoaded, isSignedIn, user, posthog]);

  return null;
}
