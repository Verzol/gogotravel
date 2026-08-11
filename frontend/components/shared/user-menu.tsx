"use client";

import { LogOut } from "lucide-react";

import { signOut } from "@/app/actions/auth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initialsOf } from "@/lib/auth/display";

export function UserMenu({ name, email }: { name: string; email: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full ring-offset-2 ring-offset-background transition data-popup-open:ring-2 data-popup-open:ring-primary/30"
            aria-label="Account menu"
          />
        }
      >
        <Avatar className="size-8">
          <AvatarFallback className="bg-secondary text-xs font-medium text-secondary-foreground">
            {initialsOf(name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {/*
          The group is not decoration: Base UI's GroupLabel reads its context
          from Menu.Group and throws without one. It also makes the label mean
          something — it names the account these actions apply to.
        */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="mb-1 flex items-center gap-3 rounded-xl bg-muted/60 px-2.5 py-2.5">
            <Avatar className="size-9">
              <AvatarFallback className="bg-secondary text-xs font-medium text-secondary-foreground">
                {initialsOf(name)}
              </AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate text-sm font-medium text-foreground">{name}</span>
              <span className="truncate text-xs font-normal text-muted-foreground">
                {email}
              </span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <form action={signOut}>
            {/*
              A menu item renders a <div role="menuitem"> by default, so it has
              to be told this one really is a button — signing out submits the
              form, and that needs the native submit behaviour.
            */}
            <DropdownMenuItem
              nativeButton
              render={
                <button type="submit" className="w-full cursor-default" />
              }
            >
              <LogOut className="size-4" aria-hidden />
              Sign out
            </DropdownMenuItem>
          </form>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
