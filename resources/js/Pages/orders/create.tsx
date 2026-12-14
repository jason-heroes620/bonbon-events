import AuthenticatedLayout from "@/Layouts/AuthenticatedLayout";
import { Head, router, useForm } from "@inertiajs/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

type VendorOption = {
    vendor_id: string;
    vendor_name: string;
};

type ApplicationOption = {
    application_id: string;
    application_code: string;
    vendor_id: string;
    event_name: string | null;
    event_count: number;
};

type OrderItemRow = {
    item_description: string;
    quantity: number;
    price: number;
};

type CreateOrderFormData = {
    application_id: string;
    charges_total: number;
    discount_price: number;
    items: OrderItemRow[];
};

type CreateOrderProps = {
    vendors: VendorOption[];
    applications: ApplicationOption[];
};

const selectClassName =
    "h-9 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

function toNumber(value: unknown): number {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
}

function formatAmount(value: number): string {
    return value.toFixed(2);
}

export default function CreateOrder({
    vendors,
    applications,
}: CreateOrderProps) {
    const [vendorId, setVendorId] = useState("");

    const form = useForm<CreateOrderFormData>({
        application_id: "",
        charges_total: 0,
        discount_price: 0,
        items: [{ item_description: "", quantity: 1, price: 0 }],
    });

    const vendorApplications = useMemo(
        () => applications.filter((a) => a.vendor_id === vendorId),
        [applications, vendorId],
    );

    const lineTotals = useMemo(
        () =>
            form.data.items.map(
                (item) => toNumber(item.quantity) * toNumber(item.price),
            ),
        [form.data.items],
    );

    const subTotal = useMemo(
        () => lineTotals.reduce((sum, value) => sum + value, 0),
        [lineTotals],
    );

    const total = useMemo(
        () =>
            Math.max(0, subTotal - toNumber(form.data.discount_price)) +
            toNumber(form.data.charges_total),
        [subTotal, form.data.discount_price, form.data.charges_total],
    );

    const onVendorChange = (value: string) => {
        setVendorId(value);
        form.setData("application_id", "");
    };

    const updateItem = (index: number, patch: Partial<OrderItemRow>) => {
        form.setData(
            "items",
            form.data.items.map((item, i) =>
                i === index ? { ...item, ...patch } : item,
            ),
        );
    };

    const addItem = () => {
        form.setData("items", [
            ...form.data.items,
            { item_description: "", quantity: 1, price: 0 },
        ]);
    };

    const removeItem = (index: number) => {
        if (form.data.items.length <= 1) return;
        form.setData(
            "items",
            form.data.items.filter((_, i) => i !== index),
        );
    };

    const itemError = (
        index: number,
        field: keyof OrderItemRow,
    ): string | undefined => {
        const key = `items.${index}.${field}`;
        return (form.errors as Record<string, string | undefined>)[key];
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        form.post("/orders", { preserveScroll: true });
    };

    return (
        <AuthenticatedLayout
            header={<h2 className="text-xl font-semibold">Orders</h2>}
        >
            <Head title="Create Order" />

            <div className="max-w-5xl space-y-4">
                <div className="rounded-lg border bg-white p-6">
                    <div className="mb-6">
                        <h1 className="text-lg font-semibold">Create Order</h1>
                        <p className="text-sm text-muted-foreground">
                            Build a custom order for a vendor application.
                        </p>
                    </div>

                    <form onSubmit={submit} className="space-y-6">
                        <div className="grid gap-4 md:grid-cols-2">
                            <div className="space-y-2">
                                <label
                                    htmlFor="vendor_id"
                                    className="text-sm font-medium"
                                >
                                    Vendor
                                </label>
                                <select
                                    id="vendor_id"
                                    className={selectClassName}
                                    value={vendorId}
                                    onChange={(e) =>
                                        onVendorChange(e.target.value)
                                    }
                                >
                                    <option value="" disabled>
                                        Select a vendor
                                    </option>
                                    {vendors.map((vendor) => (
                                        <option
                                            key={vendor.vendor_id}
                                            value={vendor.vendor_id}
                                        >
                                            {vendor.vendor_name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-2">
                                <label
                                    htmlFor="application_id"
                                    className="text-sm font-medium"
                                >
                                    Application Code
                                </label>
                                <select
                                    id="application_id"
                                    className={selectClassName}
                                    value={form.data.application_id}
                                    onChange={(e) =>
                                        form.setData(
                                            "application_id",
                                            e.target.value,
                                        )
                                    }
                                    disabled={!vendorId}
                                    aria-invalid={Boolean(
                                        form.errors.application_id,
                                    )}
                                >
                                    <option value="" disabled>
                                        {vendorId
                                            ? "Select an application"
                                            : "Select a vendor first"}
                                    </option>
                                    {vendorApplications.map((application) => (
                                        <option
                                            key={application.application_id}
                                            value={application.application_id}
                                        >
                                            {application.application_code}
                                            {application.event_name
                                                ? ` — ${application.event_name}`
                                                : ""}
                                            {application.event_count > 1
                                                ? ` (+${
                                                      application.event_count -
                                                      1
                                                  })`
                                                : ""}
                                        </option>
                                    ))}
                                </select>
                                {form.errors.application_id ? (
                                    <p className="text-sm text-destructive">
                                        {form.errors.application_id}
                                    </p>
                                ) : null}
                            </div>
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <div className="text-sm font-medium">
                                    Order Items
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={addItem}
                                >
                                    <Plus className="mr-1 h-4 w-4" />
                                    Add Item
                                </Button>
                            </div>
                            <div className="overflow-x-auto rounded-lg border">
                                <table className="w-full text-sm">
                                    <thead className="border-b bg-muted/40">
                                        <tr>
                                            <th className="px-3 py-2 text-left font-medium">
                                                Item Description
                                            </th>
                                            <th className="w-24 px-3 py-2 text-right font-medium">
                                                Qty
                                            </th>
                                            <th className="w-32 px-3 py-2 text-right font-medium">
                                                Unit Price
                                            </th>
                                            <th className="w-32 px-3 py-2 text-right font-medium">
                                                Line Total
                                            </th>
                                            <th className="w-16 px-3 py-2 text-right font-medium">
                                                &nbsp;
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {form.data.items.map((item, index) => (
                                            <tr
                                                key={index}
                                                className="border-b last:border-b-0"
                                            >
                                                <td className="px-3 py-2 align-top">
                                                    <Input
                                                        value={
                                                            item.item_description
                                                        }
                                                        onChange={(e) =>
                                                            updateItem(index, {
                                                                item_description:
                                                                    e.target
                                                                        .value,
                                                            })
                                                        }
                                                        placeholder="Item description"
                                                    />
                                                    {itemError(
                                                        index,
                                                        "item_description",
                                                    ) ? (
                                                        <p className="mt-1 text-xs text-destructive">
                                                            {itemError(
                                                                index,
                                                                "item_description",
                                                            )}
                                                        </p>
                                                    ) : null}
                                                </td>
                                                <td className="px-3 py-2 align-top">
                                                    <Input
                                                        type="number"
                                                        min={1}
                                                        max={127}
                                                        className="text-right"
                                                        value={item.quantity}
                                                        onChange={(e) =>
                                                            updateItem(index, {
                                                                quantity:
                                                                    toNumber(
                                                                        e.target
                                                                            .value,
                                                                    ),
                                                            })
                                                        }
                                                    />
                                                    {itemError(
                                                        index,
                                                        "quantity",
                                                    ) ? (
                                                        <p className="mt-1 text-xs text-destructive">
                                                            {itemError(
                                                                index,
                                                                "quantity",
                                                            )}
                                                        </p>
                                                    ) : null}
                                                </td>
                                                <td className="px-3 py-2 align-top">
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        min={0}
                                                        className="text-right"
                                                        value={item.price}
                                                        onChange={(e) =>
                                                            updateItem(index, {
                                                                price: toNumber(
                                                                    e.target
                                                                        .value,
                                                                ),
                                                            })
                                                        }
                                                    />
                                                    {itemError(index, "price") ? (
                                                        <p className="mt-1 text-xs text-destructive">
                                                            {itemError(
                                                                index,
                                                                "price",
                                                            )}
                                                        </p>
                                                    ) : null}
                                                </td>
                                                <td className="px-3 py-2 text-right align-top font-medium">
                                                    {formatAmount(
                                                        lineTotals[index] ?? 0,
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-right align-top">
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={
                                                            form.data.items
                                                                .length <= 1
                                                        }
                                                        onClick={() =>
                                                            removeItem(index)
                                                        }
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="ml-auto w-full max-w-sm space-y-3 rounded-lg border bg-muted/20 p-4">
                            <div className="flex items-center justify-between">
                                <div className="text-sm text-muted-foreground">
                                    Subtotal
                                </div>
                                <div className="text-sm font-medium">
                                    {formatAmount(subTotal)}
                                </div>
                            </div>

                            <div className="flex items-center justify-between gap-4">
                                <label
                                    htmlFor="charges_total"
                                    className="text-sm text-muted-foreground"
                                >
                                    Charges
                                </label>
                                <Input
                                    id="charges_total"
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    className="w-32 text-right"
                                    value={form.data.charges_total}
                                    onChange={(e) =>
                                        form.setData(
                                            "charges_total",
                                            toNumber(e.target.value),
                                        )
                                    }
                                />
                            </div>
                            {form.errors.charges_total ? (
                                <p className="text-xs text-destructive">
                                    {form.errors.charges_total}
                                </p>
                            ) : null}

                            <div className="flex items-center justify-between gap-4">
                                <label
                                    htmlFor="discount_price"
                                    className="text-sm text-muted-foreground"
                                >
                                    Discount
                                </label>
                                <Input
                                    id="discount_price"
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    className="w-32 text-right"
                                    value={form.data.discount_price}
                                    onChange={(e) =>
                                        form.setData(
                                            "discount_price",
                                            toNumber(e.target.value),
                                        )
                                    }
                                />
                            </div>
                            {form.errors.discount_price ? (
                                <p className="text-xs text-destructive">
                                    {form.errors.discount_price}
                                </p>
                            ) : null}

                            <div className="flex items-center justify-between border-t pt-3">
                                <div className="text-sm font-semibold">
                                    Total
                                </div>
                                <div className="text-sm font-semibold">
                                    {formatAmount(total)}
                                </div>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => router.get("/orders")}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={form.processing}
                            >
                                Create
                            </Button>
                        </div>
                    </form>
                </div>
            </div>
        </AuthenticatedLayout>
    );
}
