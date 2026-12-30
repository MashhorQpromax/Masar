"use client";

import { useActionState } from "react";
import { followError } from "@/copy/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { take, type FollowAnswer } from "../actions";

/** A request nobody has taken: one tap makes it the person's own. */
export function Take({ clientId }: { clientId: number }) {
  const [answer, send] = useActionState<FollowAnswer, FormData>(take.bind(null, clientId), {});
  return (
    <form action={send} className="fa-take">
      <SubmitButton className="btn btn--navy">استلمها</SubmitButton>
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {followError(answer.error)}
        </p>
      )}
    </form>
  );
}
