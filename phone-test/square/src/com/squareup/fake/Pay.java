package com.squareup.fake;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** "Payment complete" screen: waits for New sale, or goes back by itself if the note says AUTO. */
public class Pay extends Activity {
    static final String P = "com.squareup.pos.";

    @Override protected void onCreate(Bundle s) {
        super.onCreate(s);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(60, 400, 60, 60);
        TextView t = new TextView(this);
        t.setTextSize(24);
        t.setText("Payment complete " + getIntent().getIntExtra(P + "TOTAL_AMOUNT", 0));
        l.addView(t);
        Button ok = new Button(this);
        ok.setText("New sale");
        ok.setOnClickListener(v -> paid());
        l.addView(ok);
        Button no = new Button(this);
        no.setText("Cancel payment");
        no.setOnClickListener(v -> {
            Intent d = new Intent();
            d.putExtra(P + "ERROR_CODE", P + "ERROR_TRANSACTION_CANCELED");
            d.putExtra(P + "ERROR_DESCRIPTION", "The transaction was canceled");
            d.putExtra(P + "REQUEST_METADATA", getIntent().getStringExtra(P + "REQUEST_METADATA"));
            setResult(RESULT_CANCELED, d);
            finish();
        });
        l.addView(no);
        setContentView(l);
        String note = getIntent().getStringExtra(P + "NOTE");
        if (note != null && note.contains("AUTO")) l.postDelayed(this::paid, getIntent().getLongExtra(P + "AUTO_RETURN_TIMEOUT_MS", 60000));
    }

    void paid() {
        Intent d = new Intent();
        d.putExtra(P + "CLIENT_TRANSACTION_ID", "client-1");
        d.putExtra(P + "SERVER_TRANSACTION_ID", "server-1");
        d.putExtra(P + "REQUEST_METADATA", getIntent().getStringExtra(P + "REQUEST_METADATA"));
        setResult(RESULT_OK, d);
        finish();
    }
}
