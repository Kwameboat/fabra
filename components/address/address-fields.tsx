import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GH_REGIONS } from "@/lib/pricing/delivery";

/** Plain form fields for a Ghana delivery address (names match addressSchema). */
export function AddressFields({ defaultPhone, onRegionChange }: { defaultPhone?: string; onRegionChange?: (region: string) => void }) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor="region">Region</Label>
        <select
          id="region"
          name="region"
          required
          defaultValue=""
          onChange={onRegionChange ? (e) => onRegionChange(e.target.value) : undefined}
          className="h-12 rounded-md border border-input bg-white px-3"
        >
          <option value="" disabled>
            Choose a region
          </option>
          {GH_REGIONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="city">Town or city</Label>
        <Input id="city" name="city" required autoComplete="address-level2" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="area">Area (optional)</Label>
        <Input id="area" name="area" autoComplete="address-level3" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="landmark">Nearest landmark (optional)</Label>
        <Input id="landmark" name="landmark" placeholder="e.g. opposite the Total filling station" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="gpsCode">GhanaPostGPS address (optional)</Label>
        <Input id="gpsCode" name="gpsCode" placeholder="GA-123-4567" autoCapitalize="characters" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="addrPhone">Phone for the rider</Label>
        <Input id="addrPhone" name="phone" type="tel" inputMode="tel" required defaultValue={defaultPhone} autoComplete="tel" />
      </div>
    </div>
  );
}
