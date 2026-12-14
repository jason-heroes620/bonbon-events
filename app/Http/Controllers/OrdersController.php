<?php

namespace App\Http\Controllers;

use App\Models\ApplicationEvent;
use App\Models\Applications;
use App\Models\Invoices;
use App\Models\OrderCharges;
use App\Models\OrderItems;
use App\Models\Orders;
use App\Models\Payments;
use App\Models\Vendors;
use App\Services\ActivityLogService;
use App\Services\InvoiceService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class OrdersController extends Controller
{
    public function __construct(
        private InvoiceService $invoiceService,
        private ActivityLogService $activityLogService,
    ) {}

    public function index(Request $request): Response
    {
        $search = $request->string('search')->toString();

        $latestInvoiceTimes = Invoices::query()
            ->select('order_id', DB::raw('MAX(created_at) as max_created_at'))
            ->groupBy('order_id');

        $orders = Orders::query()
            ->leftJoinSub(
                $latestInvoiceTimes,
                'latest_invoices',
                'orders.order_id',
                '=',
                'latest_invoices.order_id',
            )
            ->leftJoin('invoices', function ($join) {
                $join->on('orders.order_id', '=', 'invoices.order_id', 'and', false)
                    ->on('invoices.created_at', '=', 'latest_invoices.max_created_at', 'and', false);
            })
            ->leftJoin('applications', 'orders.application_id', '=', 'applications.application_id')
            ->leftJoin('vendors', 'applications.vendor_id', '=', 'vendors.vendor_id')
            ->when($search !== '', function ($query) use ($search) {
                $query->where(function ($query) use ($search) {
                    $query->where('orders.order_no', 'like', "%{$search}%")
                        ->orWhere('orders.application_code', 'like', "%{$search}%")
                        ->orWhere('invoices.invoice_no', 'like', "%{$search}%")
                        ->orWhere('vendors.vendor_name', 'like', "%{$search}%");
                });
            })
            ->orderByDesc('orders.created_at')
            ->paginate(10, [
                'orders.order_id',
                'orders.order_no',
                'orders.application_id',
                'orders.application_code',
                'orders.sub_total',
                'orders.total_price',
                'orders.discount_price',
                'orders.charges_total',
                'orders.is_paid',
                'orders.is_active',
                'orders.created_at',
                'invoices.invoice_id as invoice_id',
                'invoices.invoice_no as invoice_no',
                'invoices.invoice_status as invoice_status',
                'vendors.vendor_name as vendor_name',
            ])
            ->withQueryString();

        return Inertia::render('orders/orders', [
            'orders' => $orders,
            'filters' => [
                'search' => $search,
            ],
        ]);
    }

    public function create(): Response
    {
        $vendors = Vendors::query()
            ->where('is_active', true)
            ->orderBy('vendor_name')
            ->get(['vendor_id', 'vendor_name']);

        $applications = Applications::query()
            ->whereNotNull('vendor_id')
            ->orderByDesc('created_at')
            ->get(['application_id', 'application_code', 'vendor_id']);

        $applicationIds = $applications->pluck('application_id')->all();

        $eventsByApplicationId = collect();
        if (!empty($applicationIds)) {
            $eventsByApplicationId = ApplicationEvent::query()
                ->leftJoin('events', 'application_events.event_id', '=', 'events.event_id')
                ->whereIn('application_events.application_id', $applicationIds)
                ->orderBy('events.event_start_date')
                ->orderBy('events.event_name')
                ->get([
                    'application_events.application_id',
                    'events.event_name',
                ])
                ->groupBy('application_id');
        }

        $applications = $applications->map(function ($application) use ($eventsByApplicationId) {
            $names = ($eventsByApplicationId->get($application->application_id) ?? collect())
                ->pluck('event_name')
                ->filter()
                ->values();

            return [
                'application_id' => $application->application_id,
                'application_code' => $application->application_code,
                'vendor_id' => $application->vendor_id,
                'event_name' => $names->first(),
                'event_count' => $names->count(),
            ];
        });

        return Inertia::render('orders/create', [
            'vendors' => $vendors,
            'applications' => $applications,
        ]);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'application_id' => ['nullable', 'uuid', 'exists:applications,application_id'],
            'discount_price' => ['required', 'numeric', 'min:0'],
            'charges_total' => ['required', 'numeric', 'min:0'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.item_description' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:127'],
            'items.*.price' => ['required', 'numeric', 'min:0'],
        ]);

        $application = Applications::query()
            ->where('application_id', $validated['application_id'])
            ->first(['application_id', 'application_code']);

        // if (! $application) {
        //     throw ValidationException::withMessages([
        //         'application_id' => ['Application not found.'],
        //     ]);
        // }

        $items = $validated['items'];

        $subTotal = 0.0;
        foreach ($items as $item) {
            $subTotal += ((float) $item['price']) * ((int) $item['quantity']);
        }
        $subTotal = round($subTotal, 2);

        $discount = round((float) $validated['discount_price'], 2);
        if ($discount > $subTotal) {
            throw ValidationException::withMessages([
                'discount_price' => ['Discount cannot exceed subtotal.'],
            ]);
        }

        $chargesTotal = round((float) $validated['charges_total'], 2);
        $total = round(max(0.0, $subTotal - $discount) + $chargesTotal, 2);

        $order = DB::transaction(function () use ($application, $items, $subTotal, $discount, $chargesTotal, $total) {
            do {
                $orderNo = Str::upper(Str::random(10));
            } while (Orders::query()->where('order_no', $orderNo)->exists());

            $order = Orders::create([
                'order_no' => $orderNo,
                'application_id' => $application->application_id ?? '',
                'application_code' => $application->application_code ?? '',
                'sub_total' => (string) $subTotal,
                'total_price' => (string) $total,
                'discount_price' => (string) $discount,
                'charges_total' => (string) $chargesTotal,
                'is_paid' => false,
                'is_active' => true,
            ]);

            foreach ($items as $item) {
                OrderItems::create([
                    'order_id' => $order->order_id,
                    'quantity' => (int) $item['quantity'],
                    'price' => (string) round((float) $item['price'], 2),
                    'item_description' => $item['item_description'],
                    'is_active' => true,
                ]);
            }

            if ($chargesTotal > 0) {
                OrderCharges::create([
                    'order_id' => $order->order_id,
                    'charges_id' => null,
                    'charges_name' => 'Charges',
                    'charges_type' => 'F',
                    'charges_rate' => (string) $chargesTotal,
                    'charges_amount' => (string) $chargesTotal,
                    'sort_order' => 1,
                ]);
            }

            return $order;
        });

        return redirect()->route('orders.show', $order->order_id);
    }

    public function show(Orders $order): Response
    {
        $invoice = Invoices::query()
            ->where('order_id', $order->order_id)
            ->orderByDesc('created_at')
            ->first([
                'invoice_id',
                'invoice_no',
                'invoice_date',
                'discount_amount',
                'invoice_amount',
                'invoice_status',
            ]);

        $items = OrderItems::query()
            ->where('order_id', $order->order_id)
            ->orderBy('created_at')
            ->get([
                'order_item_id',
                'quantity',
                'price',
                'item_description',
            ]);

        $charges = OrderCharges::query()
            ->where('order_id', $order->order_id)
            ->orderBy('sort_order')
            ->orderBy('created_at')
            ->get([
                'order_charge_id',
                'charges_name',
                'charges_type',
                'charges_rate',
                'charges_amount',
                'sort_order',
            ]);

        $payment = Payments::query()
            ->where('order_id', $order->order_id)
            ->orderByDesc('created_at')
            ->first([
                'payment_id',
                'transaction_id',
                'payment_amount',
                'payment_date',
                'payment_method',
                'payment_file',
            ]);

        return Inertia::render('orders/[id]', [
            'order' => $order->only([
                'order_id',
                'order_no',
                'application_id',
                'application_code',
                'sub_total',
                'total_price',
                'discount_price',
                'charges_total',
                'is_paid',
                'is_active',
                'created_at',
            ]),
            'invoice' => $invoice,
            'items' => $items,
            'charges' => $charges,
            'payment' => $payment,
        ]);
    }

    public function updatePayment(Request $request, Orders $order)
    {
        $validated = $request->validate([
            'transaction_id' => ['required', 'string', 'max:50'],
            'payment_amount' => ['required', 'numeric', 'min:0'],
            'payment_date' => ['required', 'date'],
            'payment_method' => ['required', 'string', 'max:255'],
            'payment_file' => ['required', 'file', 'max:5120'],
        ]);

        if (! (bool) ($order->is_active ?? false)) {
            throw ValidationException::withMessages([
                'order' => ['Order is no longer active.'],
            ]);
        }

        if ((bool) ($order->is_paid ?? false)) {
            throw ValidationException::withMessages([
                'order' => ['Order is already paid.'],
            ]);
        }

        if (! $order->application_id) {
            throw ValidationException::withMessages([
                'order' => ['Order has no application linked.'],
            ]);
        }

        $hasOrderItems = OrderItems::query()
            ->where('order_id', $order->order_id)
            ->where('is_active', true)
            ->exists();

        if (! $hasOrderItems) {
            throw ValidationException::withMessages([
                'order' => ['Order has no items. Please confirm booths first.'],
            ]);
        }

        $paymentFilePath = null;
        if ($request->hasFile('payment_file')) {
            $path = $request->file('payment_file')->storePublicly('payments', 'public');
            $paymentFilePath = "/storage/{$path}";
        }

        $application = Applications::query()
            ->where('application_id', $order->application_id)
            ->first(['application_id', 'application_code']);

        if (! $application) {
            throw ValidationException::withMessages([
                'order' => ['Application not found for this order.'],
            ]);
        }

        $invoice = null;

        DB::transaction(function () use ($order, $application, $validated, $paymentFilePath, &$invoice) {
            /** @var Invoices $invoice */
            $invoice = $this->invoiceService->upsertInvoiceForOrder($order, $application);

            Payments::create([
                'order_id' => $order->order_id,
                'order_no' => $order->order_no,
                'transaction_id' => $validated['transaction_id'],
                'payment_amount' => (float) $validated['payment_amount'],
                'payment_date' => Carbon::parse((string) $validated['payment_date'])->startOfDay()->toDateTimeString(),
                'payment_method' => $validated['payment_method'],
                'payment_file' => $paymentFilePath,
                'payment_status' => 1,
            ]);

            $order->update([
                'is_paid' => true,
            ]);

            $invoice->update([
                'invoice_status' => 'paid',
            ]);
        });

        $this->activityLogService->logActivity(
            applicationCode: (string) $application->application_code,
            activityType: 'Payment Updated',
            activityDescription: 'Payment updated via order detail: ' . (string) ($invoice?->invoice_no ?? ''),
            userId: (string) ($request->user()?->user_id ?? ''),
        );

        return redirect()->back();
    }

    public function showPaid(Orders $order): Response
    {
        $order = Orders::query()
            ->where('order_no', $order->order_no)
            ->first();
        $items = OrderItems::query()
            ->where('order_id', $order->order_id)
            ->orderBy('created_at')
            ->get([
                'order_item_id',
                'quantity',
                'price',
                'item_description',
            ]);

        return Inertia::render('payments/[code]', [
            'order' => $order,
            'items' => $items,
        ]);
    }
}
