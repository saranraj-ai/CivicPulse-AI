"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Bell, CheckCircle2, Settings2, User } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  LoadingState,
  Select,
} from "@/components/ui";
import { PREFERRED_LANGUAGE_OPTIONS } from "@/features/administration/components/admins-manager";

interface CitizenProfilePayload {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  preferredLanguage: string;
  citizenProfile: {
    addressLine: string | null;
    pinCode: string | null;
  } | null;
}

const PIN_REGEX = /^[1-9][0-9]{5}$/;

export function CitizenProfileCard() {
  const [profile, setProfile] = React.useState<CitizenProfilePayload | null>(null);
  const [fullName, setFullName] = React.useState("");
  const [preferredLanguage, setPreferredLanguage] = React.useState("en-IN");
  const [addressLine, setAddressLine] = React.useState("");
  const [pinCode, setPinCode] = React.useState("");

  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/citizen/profile", { credentials: "same-origin" })
      .then(async (res) => {
        const json = (await res.json()) as {
          success: boolean;
          data?: CitizenProfilePayload;
          error?: { message: string };
        };
        if (!res.ok || !json.success || !json.data) {
          throw new Error(json.error?.message ?? "Unable to load profile.");
        }
        return json.data;
      })
      .then((data) => {
        if (cancelled) return;
        setProfile(data);
        setFullName(data.fullName);
        setPreferredLanguage(data.preferredLanguage || "en-IN");
        setAddressLine(data.citizenProfile?.addressLine ?? "");
        setPinCode(data.citizenProfile?.pinCode ?? "");
        setLoadError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Unable to load citizen profile."
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    const trimmedName = fullName.trim();
    const trimmedPin = pinCode.trim();
    if (trimmedName.length < 2) {
      setSaveError("Full name must be at least 2 characters.");
      return;
    }
    if (trimmedPin && !PIN_REGEX.test(trimmedPin)) {
      setSaveError("Enter a valid 6-digit Indian PIN code.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/citizen/profile", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: trimmedName,
          preferredLanguage,
          addressLine: addressLine.trim() || undefined,
          pinCode: trimmedPin || undefined,
        }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !json.success) {
        setSaveError(json.error?.message ?? "Failed to update profile.");
        return;
      }

      setSaveSuccess("Citizen profile preferences saved.");
      setRefreshTick((t) => t + 1);
    } catch {
      setSaveError("Network error while saving profile.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <User className="h-4 w-4 text-cyan-700" aria-hidden="true" />
            <span>My Profile &amp; Communication Settings</span>
          </CardTitle>
          <CardDescription>
            Keep your contact address, PIN code, and alert preferences up to date.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/notifications">
            <Button variant="outline" size="sm" leftIcon={<Bell className="h-4 w-4" />}>
              Notifications
            </Button>
          </Link>
          <Link href="/notifications/preferences">
            <Button variant="outline" size="sm" leftIcon={<Settings2 className="h-4 w-4" />}>
              Alert Preferences
            </Button>
          </Link>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <LoadingState title="Loading Profile" />
        ) : loadError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800">
            <span>{loadError}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setIsLoading(true);
                setLoadError(null);
                setRefreshTick((t) => t + 1);
              }}
            >
              Retry
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4" noValidate>
            {saveError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{saveError}</span>
              </div>
            ) : null}

            {saveSuccess ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <span>{saveSuccess}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="citizen-profile-name" label="Full Name" required>
                <Input
                  id="citizen-profile-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isSaving}
                />
              </FormField>

              <FormField id="citizen-profile-email" label="Email Address (Verified Account)">
                <Input
                  id="citizen-profile-email"
                  value={profile?.email ?? ""}
                  disabled
                  readOnly
                />
              </FormField>

              <FormField id="citizen-profile-language" label="Preferred Language">
                <Select
                  id="citizen-profile-language"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  options={[...PREFERRED_LANGUAGE_OPTIONS]}
                  disabled={isSaving}
                />
              </FormField>

              <FormField id="citizen-profile-pin" label="PIN Code (6 digits)">
                <Input
                  id="citizen-profile-pin"
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="600001"
                  maxLength={6}
                  disabled={isSaving}
                />
              </FormField>

              <div className="sm:col-span-2">
                <FormField id="citizen-profile-address" label="Residential Address Line">
                  <Input
                    id="citizen-profile-address"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    placeholder="Street / Locality / Landmark"
                    disabled={isSaving}
                  />
                </FormField>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
                Save Profile
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
