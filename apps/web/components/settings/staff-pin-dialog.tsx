"use client";

import { pinSchema } from "@maxora/types";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { useSetStaffPin, type StaffMember } from "@/hooks/use-staff";
import { ApiError } from "@/lib/api";

/** Set, change or remove the quick-sign-in PIN of one staff account (your own PIN also asks for your password). */
export function StaffPinDialog({ member, isSelf }: { member: StaffMember; isSelf: boolean }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const setStaffPin = useSetStaffPin();

  const close = () => {
    setOpen(false);
    setPin("");
    setConfirm("");
    setPassword("");
  };

  const send = (value: string | null) => {
    setStaffPin.mutate(
      { id: member.id, pin: value, currentPassword: isSelf ? password : undefined },
      {
        onSuccess: (res) => {
          if (value === null) toast.success(`PIN removed for ${member.name}`);
          else if (!res.pinLoginAvailable)
            toast.success(`PIN saved for ${member.name}. PIN sign-in stays off while two-factor authentication is on.`);
          else toast.success(`PIN saved for ${member.name}`);
          close();
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : "Could not save the PIN"),
      },
    );
  };

  const onSave = (e: React.FormEvent) => {
    e.preventDefault();
    const check = pinSchema.safeParse(pin);
    if (!check.success) return toast.error(check.error.issues[0]?.message ?? "Invalid PIN");
    if (pin !== confirm) return toast.error("The two PINs do not match");
    if (isSelf && !password) return toast.error("Enter your current password");
    send(pin);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs text-muted-foreground"
            title={member.hasPin ? "Change or remove the sign-in PIN" : "Set a sign-in PIN"}
          >
            {member.hasPin ? "PIN set" : "Set PIN"}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={onSave} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{member.hasPin ? "Change PIN" : "Set PIN"} for {member.name}</DialogTitle>
            <DialogDescription>
              A PIN (4 to 8 digits) lets {isSelf ? "you" : "them"} sign in quickly on the login page&apos;s PIN tab.
              {member.twoFactorEnabled ? " PIN sign-in stays off while two-factor authentication is on." : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <Label htmlFor="pin-new">New PIN</Label>
            <PasswordInput
              id="pin-new"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              required
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pin-confirm">Type the PIN again</Label>
            <PasswordInput
              id="pin-confirm"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
              required
            />
          </div>
          {isSelf && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="pin-password">Your current password</Label>
              <PasswordInput
                id="pin-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {member.hasPin ? (
              <Button
                type="button"
                variant="outline"
                disabled={setStaffPin.isPending || (isSelf && !password)}
                title={isSelf && !password ? "Enter your current password first" : undefined}
                onClick={() => send(null)}
              >
                Remove PIN
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={setStaffPin.isPending}>
              {setStaffPin.isPending ? "Saving…" : "Save PIN"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
