"use client";

import { PASSWORD_MIN_LENGTH } from "@maxora/types";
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
import { Switch } from "@/components/ui/switch";
import { useUpdateStaff, type StaffMember } from "@/hooks/use-staff";
import { ApiError } from "@/lib/api";

/** Give a staff member a new password. By default they must choose their own at the next sign-in. */
export function ResetPasswordDialog({ member }: { member: StaffMember }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const update = useUpdateStaff();

  const close = () => {
    setOpen(false);
    setPassword("");
    setMustChange(true);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    update.mutate(
      { id: member.id, dto: { password, mustChangePassword: mustChange } },
      {
        onSuccess: () => {
          toast.success(`New password set for ${member.name}. Their other sessions were signed out.`);
          close();
        },
        onError: (err) => toast.error(err instanceof ApiError ? err.message : "Could not set the password"),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger
        render={
          <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" title="Set a new password">
            Reset password
          </Button>
        }
      />
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>New password for {member.name}</DialogTitle>
            <DialogDescription>They are signed out everywhere and use this password next time.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rp-password">New password</Label>
            <PasswordInput
              id="rp-password"
              autoComplete="new-password"
              placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
              minLength={PASSWORD_MIN_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
            />
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Ask them to choose a new password at first sign-in</span>
            <Switch checked={mustChange} onCheckedChange={setMustChange} aria-label="Must change password at first sign-in" />
          </label>
          <DialogFooter>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Set password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
